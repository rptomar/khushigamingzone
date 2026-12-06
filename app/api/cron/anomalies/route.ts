import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db, alerts, invoices, sessions, tenants } from "@/lib/db";
import { getScopedDb } from "@/lib/db/scoped";
import { getAuthSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/rbac";
import { env } from "@/lib/validation/env";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const { searchParams } = new URL(req.url);
    const secret = searchParams.get("secret") || authHeader?.replace("Bearer ", "");
    const userSession = await getAuthSession();

    const isCronValid = secret === env.CRON_SECRET;
    const isStaffAuthorized = userSession && hasPermission(userSession.role, "view:owner_dashboard");

    if (!isCronValid && !isStaffAuthorized && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Unauthorized cron execution" }, { status: 401 });
    }

    const now = Date.now();
    let anomaliesCount = 0;

    // Fetch active/stopping sessions (scoped if triggered by owner, global if Vercel cron)
    const openSessions = userSession?.tenantId
      ? await db
          .select()
          .from(sessions)
          .where(
            and(
              eq(sessions.tenantId, userSession.tenantId),
              inArray(sessions.status, ["active", "stopping"])
            )
          )
      : await db
          .select()
          .from(sessions)
          .where(inArray(sessions.status, ["active", "stopping"]));

    for (const session of openSessions) {
      if (session.status === "active") {
        const durationHours = (now - session.startedAt.getTime()) / 3600000;
        if (durationHours > 4) {
          const alertId = crypto
            .createHash("sha1")
            .update(`long:${session.id}`)
            .digest("hex")
            .slice(0, 32);
          const [existing] = await db
            .select({ id: alerts.id })
            .from(alerts)
            .where(eq(alerts.id, alertId))
            .limit(1);

          if (!existing) {
            await db.insert(alerts).values({
              id: alertId,
              tenantId: session.tenantId,
              outletId: session.outletId,
              sessionId: session.id,
              resourceId: session.resourceId,
              type: "long_running",
              severity: "warning",
              message: `Session ${session.id.slice(-6)} has been running for ${durationHours.toFixed(1)} hours without pause or end. Please verify with floor staff.`,
              resolved: false,
            });
            anomaliesCount++;
          }
        }
      }

      if (session.status === "stopping" && session.stopRequestedAt) {
        const waitingMins = (now - session.stopRequestedAt.getTime()) / 60000;
        if (waitingMins > 10) {
          const alertId = crypto
            .createHash("sha1")
            .update(`wait:${session.id}`)
            .digest("hex")
            .slice(0, 32);
          const [existing] = await db
            .select({ id: alerts.id })
            .from(alerts)
            .where(eq(alerts.id, alertId))
            .limit(1);

          if (!existing) {
            await db.insert(alerts).values({
              id: alertId,
              tenantId: session.tenantId,
              outletId: session.outletId,
              sessionId: session.id,
              resourceId: session.resourceId,
              type: "stuck_stopping",
              severity: "warning",
              message: `Customer requested stop ${Math.round(waitingMins)} mins ago, but reception has not confirmed the bill.`,
              resolved: false,
            });
            anomaliesCount++;
          }
        }
      }
    }

    // Check void invoices in past 24 hours
    const oneDayAgo = new Date(now - 86400000);
    const voidInvoices = await db
      .select({ id: invoices.id, tenantId: invoices.tenantId })
      .from(invoices)
      .where(and(eq(invoices.status, "void"), gte(invoices.createdAt, oneDayAgo)));

    const voidsByTenant = new Map<string, number>();
    for (const inv of voidInvoices) {
      voidsByTenant.set(inv.tenantId, (voidsByTenant.get(inv.tenantId) || 0) + 1);
    }

    for (const [tenantId, voidCount] of voidsByTenant.entries()) {
      if (voidCount >= 3) {
        const alertId = crypto
          .createHash("sha1")
          .update(`voids:${tenantId}:${new Date().toISOString().slice(0, 10)}`)
          .digest("hex")
          .slice(0, 32);
        const [existing] = await db
          .select({ id: alerts.id })
          .from(alerts)
          .where(eq(alerts.id, alertId))
          .limit(1);

        if (!existing) {
          await db.insert(alerts).values({
            id: alertId,
            tenantId,
            type: "excessive_voids",
            severity: "critical",
            message: `Elevated void activity: ${voidCount} invoices voided today. High potential for cash theft or unrecorded play.`,
            resolved: false,
          });
          anomaliesCount++;
        }
      }
    }

    // Check 10m break overtime and 30m unpaid invoice deadline per tenant
    const tenantIds = userSession?.tenantId
      ? [userSession.tenantId]
      : (await db.select({ id: tenants.id }).from(tenants)).map((t) => t.id);

    for (const tId of tenantIds) {
      const res = await getScopedDb(tId).checkBreakAndOverdueAnomalies();
      anomaliesCount += res.breakAlertsCreated + res.overdueAlertsCreated;
    }

    const activeAlerts = userSession?.tenantId
      ? await db
          .select({ id: alerts.id })
          .from(alerts)
          .where(and(eq(alerts.tenantId, userSession.tenantId), eq(alerts.resolved, false)))
      : await db.select({ id: alerts.id }).from(alerts).where(eq(alerts.resolved, false));

    return NextResponse.json({
      status: "success",
      timestamp: new Date().toISOString(),
      checkedSessions: openSessions.length,
      anomaliesFound: anomaliesCount,
      activeAlertsCount: activeAlerts.length,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
