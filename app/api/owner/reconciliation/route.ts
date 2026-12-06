import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, alerts, auditLog, invoices, payments, resources, sessions } from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";
import { formatPaise } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireAuthSession("view:reports");
    if (auth.errorResponse) return auth.errorResponse;

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [rows, recentAuditRows] = await Promise.all([
      db
        .select({
          id: payments.id,
          amountPaise: payments.amountPaise,
          receivedBy: payments.receivedBy,
          createdAt: payments.createdAt,
          invoiceNo: invoices.invoiceNo,
          tableName: resources.name,
        })
        .from(payments)
        .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
        .leftJoin(sessions, eq(invoices.sessionId, sessions.id))
        .leftJoin(resources, eq(sessions.resourceId, resources.id))
        .where(
          and(
            eq(payments.tenantId, auth.tenantId),
            eq(payments.method, "cash"),
            eq(payments.status, "completed"),
            gte(payments.createdAt, todayStart)
          )
        )
        .orderBy(desc(payments.createdAt)),
      db
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.tenantId, auth.tenantId),
            eq(auditLog.action, "cash_reconciliation_signed")
          )
        )
        .orderBy(desc(auditLog.createdAt))
        .limit(10),
    ]);

    const expectedCashPaise = rows.reduce((acc, p) => acc + p.amountPaise, 0);
    const transactions = rows.map((r) => ({
      id: r.id,
      invoiceNo: r.invoiceNo || "N/A",
      tableName: r.tableName || "Table Station",
      amountPaise: r.amountPaise,
      receivedBy: r.receivedBy || "Receptionist",
      createdAt: r.createdAt.toISOString(),
    }));

    const recentAudits = recentAuditRows.map((a) => ({
      id: a.id,
      actorName: a.actorName,
      expectedPaise: (a.beforeState as any)?.expectedPaise ?? 0,
      countedPaise: (a.afterState as any)?.countedPaise ?? 0,
      variancePaise: (a.afterState as any)?.variancePaise ?? 0,
      reason: a.reason,
      createdAt: a.createdAt.toISOString(),
    }));

    return NextResponse.json({
      expectedCashPaise,
      cashTransactionsCount: transactions.length,
      transactions,
      recentAudits,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { expectedPaise, countedPaise, variancePaise, notes, auditedBy } = body;

    const now = new Date();
    const auditorName = auditedBy || auth.session.name;

    await db.insert(auditLog).values({
      tenantId: auth.tenantId,
      actorId: auth.session.userId,
      actorName: auditorName,
      actorRole: auth.session.role,
      action: "cash_reconciliation_signed",
      entity: "cash_drawer",
      beforeState: { expectedPaise },
      afterState: { countedPaise, variancePaise },
      reason: `Cash reconciliation completed. Expected: ${formatPaise(expectedPaise)}, Counted: ${formatPaise(countedPaise)}, Variance: ${formatPaise(variancePaise)}. Notes: ${notes || "None"}`,
      createdAt: now,
    });

    if (variancePaise < 0) {
      await db.insert(alerts).values({
        tenantId: auth.tenantId,
        type: "cash_drawer_shortage",
        severity: "critical",
        message: `CASH SHORTAGE DETECTED: Physical drawer short by ${formatPaise(Math.abs(variancePaise))}. Expected ${formatPaise(expectedPaise)} but counted ${formatPaise(countedPaise)}. Audited by ${auditorName}.`,
        payload: { expectedPaise, countedPaise, variancePaise },
        resolved: false,
        createdAt: now,
      });
    }

    return NextResponse.json({ success: true, message: "Cash drawer audit locked successfully" });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
