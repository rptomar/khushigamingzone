import { NextResponse } from "next/server";
import { and, eq, gte } from "drizzle-orm";
import { db, payments } from "@/lib/db";
import {
  getScopedDb,
  MAX_BREAK_SECONDS,
  PAYMENT_DEADLINE_MINUTES,
} from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { computeCharge } from "@/lib/domain/pricing";
import { getPaymentProvider } from "@/lib/providers/payment";

export async function GET() {
  try {
    const auth = await requireAuthSession("view:live_board");
    if (auth.errorResponse) return auth.errorResponse;

    const scoped = getScopedDb(auth.tenantId);

    // Check 10m break overtime and 30m unpaid invoice deadline automatically
    await scoped.checkBreakAndOverdueAnomalies();

    const [resources, tenant, upcomingBookings, openFoodOrders] = await Promise.all([
      scoped.getResources(),
      scoped.getTenant(),
      scoped.getUpcomingBookings(),
      scoped.getFoodOrders({ limit: 80 }),
    ]);
    const foodEnabled = Boolean(tenant?.foodEnabled);
    const now = new Date();
    const paymentProvider = getPaymentProvider();

    const tableCards = await Promise.all(
      resources.map(async (r) => {
        let session: any = null;
        let elapsedSeconds = 0;
        let runningAmountPaise = 0;
        let invoice: any = null;
        let upiQrDataUrl: string | null = null;
        let upiDeepLink: string | null = null;
        let breakUsedSeconds = 0;
        let breakRemainingSeconds = MAX_BREAK_SECONDS;
        let isBreakOverdue = false;
        let effectivePausedSec = 0;
        let effectiveRatePerHourPaise = r.hourlyRatePaise;
        let supportsLiveCharge = false;
        let paymentRemainingSeconds: number | null = null;
        let isPaymentOverdue = false;

        if (r.currentSessionId) {
          session = await scoped.getSessionById(r.currentSessionId);
          if (session) {
            const startedAt = new Date(session.startedAt);
            const currentPauseSec =
              session.status === "paused" && session.lastPausedAt
                ? Math.max(
                    0,
                    Math.floor((now.getTime() - new Date(session.lastPausedAt).getTime()) / 1000)
                  )
                : 0;

            breakUsedSeconds = session.pausedTotalSec + currentPauseSec;
            breakRemainingSeconds = Math.max(0, MAX_BREAK_SECONDS - breakUsedSeconds);
            isBreakOverdue =
              session.status === "paused" && breakUsedSeconds > MAX_BREAK_SECONDS;

            effectivePausedSec = Math.min(MAX_BREAK_SECONDS, breakUsedSeconds);
            const effectiveEnd = session.endedAt ? new Date(session.endedAt) : now;

            elapsedSeconds = Math.max(
              0,
              Math.floor((effectiveEnd.getTime() - startedAt.getTime()) / 1000) - effectivePausedSec
            );

            const plan = await scoped.getPlanConfigForResource(r, session.planId);
            const chargeResult = computeCharge({
              plan,
              startedAt: session.startedAt,
              endedAt: effectiveEnd,
              now,
              pausedSec: effectivePausedSec,
            });

            runningAmountPaise = chargeResult.subtotalPaise;
            const isVipPass = Boolean(
              session.notes?.includes("VIP:") ||
                session.notes?.toLowerCase().includes("membership")
            );
            const baseHourly =
              plan.type === "per_minute" ? plan.ratePaise * 60 : plan.ratePaise;
            effectiveRatePerHourPaise = isVipPass
              ? 0
              : Math.round(baseHourly * chargeResult.peakMultiplier);
            supportsLiveCharge =
              !isVipPass && plan.rounding === "none" && (plan.minChargePaise || 0) === 0;

            if (session.status === "billed" || r.status === "awaiting_payment") {
              invoice = await scoped.getInvoiceBySessionId(session.id);
              if (invoice) {
                if (invoice.status === "issued") {
                  const deadlineMs =
                    new Date(invoice.issuedAt).getTime() +
                    PAYMENT_DEADLINE_MINUTES * 60 * 1000;
                  const diffSec = Math.floor((deadlineMs - now.getTime()) / 1000);
                  paymentRemainingSeconds = Math.max(0, diffSec);
                  isPaymentOverdue = diffSec < 0;
                }

                const qr = await paymentProvider.createUpiQr({
                  invoiceId: invoice.id,
                  invoiceNo: invoice.invoiceNo,
                  amountPaise: invoice.totalPaise,
                  upiVpa: tenant?.upiVpa || "ps07gaming@upi",
                  merchantName: tenant?.name || "Ps07 Gaming Arena",
                  note: `Session ${r.name}`,
                });
                upiQrDataUrl = qr.qrDataUrl;
                upiDeepLink = qr.upiUri;
              }
            }
          }
        }

        // Match non-cancelled unbilled food orders (or orders linked to current session/invoice)
        const tableFoodOrders = openFoodOrders.filter(
          (o) =>
            o.resourceId === r.id &&
            o.status !== "cancelled" &&
            ((invoice && o.invoiceId === invoice.id) ||
              (!o.invoiceId && (o.sessionId === null || o.sessionId === r.currentSessionId)))
        );
        const foodSubtotalPaise = tableFoodOrders.reduce((s, o) => s + o.subtotalPaise, 0);
        const foodTaxPaise = tableFoodOrders.reduce((s, o) => s + o.taxPaise, 0);
        const foodTotalPaise = tableFoodOrders.reduce((s, o) => s + o.totalPaise, 0);
        const pendingKitchenCount = tableFoodOrders.filter((o) =>
          ["placed", "preparing", "ready"].includes(o.status)
        ).length;

        return {
          ...r,
          session,
          elapsedSeconds,
          effectivePausedSec,
          runningAmountPaise,
          effectiveRatePerHourPaise,
          supportsLiveCharge,
          invoice,
          upiQrDataUrl,
          upiDeepLink,
          breakUsedSeconds,
          breakRemainingSeconds,
          isBreakOverdue,
          paymentRemainingSeconds,
          isPaymentOverdue,
          foodOrders: tableFoodOrders,
          foodSummary: {
            count: tableFoodOrders.length,
            pendingKitchenCount,
            subtotalPaise: foodSubtotalPaise,
            taxPaise: foodTaxPaise,
            totalPaise: foodTotalPaise,
          },
        };
      })
    );

    // Today's collection summary from PostgreSQL
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayPayments = await db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, auth.tenantId),
          eq(payments.status, "completed"),
          gte(payments.createdAt, startOfDay)
        )
      );

    const todayCashPaise = todayPayments
      .filter((p) => p.method === "cash")
      .reduce((sum, p) => sum + p.amountPaise, 0);

    const todayUpiPaise = todayPayments
      .filter((p) => p.method === "upi")
      .reduce((sum, p) => sum + p.amountPaise, 0);

    const todayOtherPaise = todayPayments
      .filter((p) => p.method !== "cash" && p.method !== "upi")
      .reduce((sum, p) => sum + p.amountPaise, 0);

    const todayTotalPaise = todayCashPaise + todayUpiPaise + todayOtherPaise;

    const activeTablesCount = tableCards.filter(
      (c) => c.status === "running" || c.status === "stopping"
    ).length;

    const stoppingRequestsCount = tableCards.filter(
      (c) => c.status === "stopping"
    ).length;

    const breakOverdueCount = tableCards.filter((c) => c.isBreakOverdue).length;
    const unpaidOverdueCount = tableCards.filter((c) => c.isPaymentOverdue).length;

    const activeFoodOrdersCount = openFoodOrders.filter((o) =>
      ["placed", "preparing", "ready"].includes(o.status)
    ).length;

    return NextResponse.json({
      serverTimeMs: now.getTime(),
      tenant: tenant
        ? {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            logoUrl: tenant.logoUrl,
            brandColor: tenant.brandColor,
          }
        : null,
      foodEnabled,
      tables: tableCards,
      bookings: upcomingBookings,
      summary: {
        todayTotalPaise,
        todayCashPaise,
        todayUpiPaise,
        activeTablesCount,
        totalTablesCount: tableCards.length,
        stoppingRequestsCount,
        breakOverdueCount,
        unpaidOverdueCount,
        activeFoodOrdersCount,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load reception board" },
      { status: 500 }
    );
  }
}
