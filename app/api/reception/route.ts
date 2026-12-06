import { NextResponse } from "next/server";
import { and, eq, gte } from "drizzle-orm";
import { db, payments } from "@/lib/db";
import { getScopedDb } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { computeCharge } from "@/lib/domain/pricing";

export async function GET() {
  try {
    const auth = await requireAuthSession("view:live_board");
    if (auth.errorResponse) return auth.errorResponse;

    const scoped = getScopedDb(auth.tenantId);
    const resources = await scoped.getResources();
    const now = new Date();

    const tableCards = await Promise.all(
      resources.map(async (r) => {
        let session: any = null;
        let elapsedSeconds = 0;
        let runningAmountPaise = 0;
        let invoice: any = null;

        if (r.currentSessionId) {
          session = await scoped.getSessionById(r.currentSessionId);
          if (session) {
            const startedAt = new Date(session.startedAt);
            const effectiveEnd =
              session.status === "paused" && session.lastPausedAt
                ? new Date(session.lastPausedAt)
                : session.endedAt
                ? new Date(session.endedAt)
                : now;

            elapsedSeconds = Math.max(
              0,
              Math.floor((effectiveEnd.getTime() - startedAt.getTime()) / 1000) -
                session.pausedTotalSec
            );

            const plan = await scoped.getPlanConfigForResource(r, session.planId);
            const chargeResult = computeCharge({
              plan,
              startedAt: session.startedAt,
              endedAt: effectiveEnd,
              now,
              pausedSec: session.pausedTotalSec,
            });

            runningAmountPaise = chargeResult.subtotalPaise;

            if (session.status === "billed" || r.status === "awaiting_payment") {
              invoice = await scoped.getInvoiceBySessionId(session.id);
            }
          }
        }

        return {
          ...r,
          session,
          elapsedSeconds,
          runningAmountPaise,
          invoice,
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

    return NextResponse.json({
      tables: tableCards,
      summary: {
        todayTotalPaise,
        todayCashPaise,
        todayUpiPaise,
        activeTablesCount,
        totalTablesCount: tableCards.length,
        stoppingRequestsCount,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load reception board" },
      { status: 500 }
    );
  }
}
