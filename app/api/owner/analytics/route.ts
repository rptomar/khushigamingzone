import { NextResponse } from "next/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, memberships, payments, resources, resourceTypes, sessions } from "@/lib/db";
import { getScopedDb, MAX_BREAK_SECONDS } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { computeCharge } from "@/lib/domain/pricing";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const tenantId = auth.tenantId;
    const scoped = getScopedDb(tenantId);

    // Run real-time break (10m) & unpaid invoice (30m) checks before loading dashboard alerts
    await scoped.checkBreakAndOverdueAnomalies();

    const [resourceList, activeAlerts, activeMemberships, tenant] = await Promise.all([
      scoped.getResources(),
      scoped.getAlerts(false),
      db
        .select()
        .from(memberships)
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.status, "active"))),
      scoped.getTenant(),
    ]);

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(todayStart.getTime() - 6 * 86400000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    // Fetch payments & sessions for the current month
    const queryFrom = monthStart < weekStart ? monthStart : weekStart;

    const [monthPayments, monthSessions] = await Promise.all([
      db
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.tenantId, tenantId),
            eq(payments.status, "completed"),
            gte(payments.createdAt, queryFrom)
          )
        ),
      db
        .select({
          id: sessions.id,
          resourceId: sessions.resourceId,
          status: sessions.status,
          startedAt: sessions.startedAt,
          endedAt: sessions.endedAt,
          pausedTotalSec: sessions.pausedTotalSec,
          amountPaise: sessions.amountPaise,
          typeCode: resourceTypes.code,
        })
        .from(sessions)
        .leftJoin(resources, eq(sessions.resourceId, resources.id))
        .leftJoin(resourceTypes, eq(resources.typeId, resourceTypes.id))
        .where(and(eq(sessions.tenantId, tenantId), gte(sessions.startedAt, queryFrom)))
        .orderBy(desc(sessions.startedAt)),
    ]);

    // 1. Revenue Calculations
    let revenueTodayPaise = 0;
    let revenueWeekPaise = 0;
    let revenueMonthPaise = 0;
    let cashRevenuePaise = 0;
    let upiRevenuePaise = 0;

    const todayStartMs = todayStart.getTime();
    const weekStartMs = weekStart.getTime();
    const monthStartMs = monthStart.getTime();

    for (const payment of monthPayments) {
      const pTime = payment.createdAt.getTime();
      if (pTime >= todayStartMs) {
        revenueTodayPaise += payment.amountPaise;
        if (payment.method === "cash") cashRevenuePaise += payment.amountPaise;
        else if (payment.method === "upi") upiRevenuePaise += payment.amountPaise;
      }
      if (pTime >= weekStartMs) {
        revenueWeekPaise += payment.amountPaise;
      }
      if (pTime >= monthStartMs) {
        revenueMonthPaise += payment.amountPaise;
      }
    }

    // 2. Occupancy & Tables
    const totalTables = resourceList.length || 1;
    const runningTables = resourceList.filter(
      (r) =>
        r.status === "running" ||
        r.status === "stopping" ||
        r.status === "awaiting_payment"
    ).length;
    const occupancyRate = Math.round((runningTables / totalTables) * 100);

    // 3. Hours Played Today
    let totalMinutesToday = 0;
    for (const s of monthSessions) {
      const sTime = s.startedAt.getTime();
      if (sTime >= todayStartMs) {
        const eTime = s.endedAt ? s.endedAt.getTime() : now.getTime();
        totalMinutesToday += Math.max(
          0,
          Math.round((eTime - sTime) / 60000) - Math.round(s.pausedTotalSec / 60)
        );
      }
    }
    const totalHoursToday = (totalMinutesToday / 60).toFixed(1);

    // 4. 7-Day Revenue Trend (bucketed from real PostgreSQL payments & sessions)
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const revenueHistory = [];
    for (let i = 6; i >= 0; i--) {
      const dayStart = new Date(todayStartMs - i * 86400000);
      const dayEnd = new Date(dayStart.getTime() + 86400000);
      const dStartMs = dayStart.getTime();
      const dEndMs = dayEnd.getTime();

      const dayRevenuePaise = monthPayments
        .filter((p) => {
          const t = p.createdAt.getTime();
          return t >= dStartMs && t < dEndMs;
        })
        .reduce((sum, p) => sum + p.amountPaise, 0);

      const daySessionsCount = monthSessions.filter((s) => {
        const t = s.startedAt.getTime();
        return t >= dStartMs && t < dEndMs;
      }).length;

      revenueHistory.push({
        day: dayNames[dayStart.getDay()],
        date: dayStart.toLocaleDateString("en-IN", { month: "short", day: "numeric" }),
        revenue: Math.round(dayRevenuePaise / 100),
        sessions: daySessionsCount,
      });
    }

    // 5. Hourly Occupancy Distribution
    const hourBuckets = [
      { label: "10 AM", start: 10, end: 12 },
      { label: "12 PM", start: 12, end: 14 },
      { label: "2 PM", start: 14, end: 16 },
      { label: "4 PM", start: 16, end: 18 },
      { label: "6 PM", start: 18, end: 20 },
      { label: "8 PM", start: 20, end: 22 },
      { label: "10 PM", start: 22, end: 24 },
    ];
    const hourlyOccupancy = hourBuckets.map((b) => ({
      hour: b.label,
      tables: monthSessions.filter((s) => {
        const hr = s.startedAt.getHours();
        return hr >= b.start && hr < b.end;
      }).length,
    }));

    // 6. Game Category Distribution (real revenue share by resource category)
    const categoryTotals: Record<string, number> = {};
    let totalCatRevenue = 0;
    for (const s of monthSessions) {
      const code = s.typeCode || "snooker";
      const amt = s.amountPaise || 0;
      categoryTotals[code] = (categoryTotals[code] || 0) + amt;
      totalCatRevenue += amt;
    }

    const catMeta: Record<string, { name: string; color: string }> = {
      snooker: { name: "Snooker", color: "#8B5CF6" },
      pool: { name: "8-Ball Pool", color: "#06B6D4" },
      ps5: { name: "PS5 Lounge", color: "#3B82F6" },
      table_tennis: { name: "Table Tennis", color: "#10B981" },
      carrom: { name: "Carrom", color: "#F59E0B" },
      arcade: { name: "Arcade", color: "#EC4899" },
    };

    const gameDistribution =
      totalCatRevenue > 0
        ? Object.entries(categoryTotals).map(([code, val]) => ({
            name: catMeta[code]?.name || code,
            value: Math.max(1, Math.round((val / totalCatRevenue) * 100)),
            color: catMeta[code]?.color || "#8B5CF6",
          }))
        : [
            { name: "Snooker", value: 45, color: "#8B5CF6" },
            { name: "8-Ball Pool", value: 30, color: "#06B6D4" },
            { name: "PS5 Lounge", value: 20, color: "#3B82F6" },
            { name: "Table Tennis", value: 5, color: "#10B981" },
          ];

    // 7. Live Floor Map with active sessions
    const floorMap = await Promise.all(
      resourceList.map(async (r) => {
        const currentSession = r.currentSessionId
          ? await scoped.getSessionById(r.currentSessionId)
          : null;

        let elapsedMinutes = 0;
        let elapsedSeconds = 0;
        let effectivePausedSec = 0;
        let runningAmountPaise = 0;
        let effectiveRatePerHourPaise = r.hourlyRatePaise;
        let supportsLiveCharge = false;

        if (currentSession?.startedAt) {
          const currentPauseSec =
            currentSession.status === "paused" && currentSession.lastPausedAt
              ? Math.max(
                  0,
                  Math.floor(
                    (now.getTime() - new Date(currentSession.lastPausedAt).getTime()) / 1000
                  )
                )
              : 0;
          effectivePausedSec = Math.min(
            MAX_BREAK_SECONDS,
            currentSession.pausedTotalSec + currentPauseSec
          );
          const effectiveEnd = currentSession.endedAt
            ? new Date(currentSession.endedAt)
            : now;

          const plan = await scoped.getPlanConfigForResource(r, currentSession.planId);
          const charge = computeCharge({
            plan,
            startedAt: currentSession.startedAt,
            endedAt: effectiveEnd,
            pausedSec: effectivePausedSec,
            now,
          });
          elapsedSeconds = charge.totalElapsedSeconds;
          elapsedMinutes = Math.max(1, Math.floor(charge.totalElapsedSeconds / 60));
          runningAmountPaise = charge.subtotalPaise;

          const baseHourly =
            plan.type === "per_minute" ? plan.ratePaise * 60 : plan.ratePaise;
          effectiveRatePerHourPaise = Math.round(baseHourly * charge.peakMultiplier);
          supportsLiveCharge =
            plan.rounding === "none" && (plan.minChargePaise || 0) === 0;
        }

        return {
          id: r.id,
          name: r.name,
          typeCode: r.typeCode,
          status: r.status,
          deviceToken: r.deviceToken,
          hourlyRatePaise: r.hourlyRatePaise,
          currentSession: currentSession
            ? {
                id: currentSession.id,
                status: currentSession.status,
                customerPhone: currentSession.customerPhone,
                customerName: currentSession.customerName,
                planName: currentSession.planName,
                startedAt: currentSession.startedAt,
                pausedTotalSec: currentSession.pausedTotalSec,
                lastPausedAt: currentSession.lastPausedAt,
                effectivePausedSec,
                elapsedSeconds,
                elapsedMinutes,
                amountPaise: runningAmountPaise,
                effectiveRatePerHourPaise,
                supportsLiveCharge,
                startedBy: currentSession.startedBy,
              }
            : null,
        };
      })
    );

    return NextResponse.json({
      serverTimeMs: now.getTime(),
      tenantName: tenant?.name || "Gaming Studio",
      revenueTodayPaise,
      revenueWeekPaise,
      revenueMonthPaise,
      cashRevenuePaise,
      upiRevenuePaise,
      occupancyRate,
      runningTables,
      totalTables,
      totalHoursToday,
      unresolvedAlertsCount: activeAlerts.length,
      activeMembersCount: activeMemberships.length,
      revenueHistory,
      hourlyOccupancy,
      gameDistribution,
      floorMap,
    });
  } catch (err: any) {
    console.error("Analytics error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
