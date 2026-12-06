import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  customers,
  invoices,
  pricingPlans,
  resources,
  resourceTypes,
  sessions,
} from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthSession("view:reports");
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(req.url);
    const query = (searchParams.get("q") || "").toLowerCase().trim();
    const status = searchParams.get("status");
    const tableId = searchParams.get("tableId");

    const conditions = [eq(sessions.tenantId, auth.tenantId)];
    if (status && status !== "all") {
      conditions.push(eq(sessions.status, status));
    }
    if (tableId && tableId !== "all") {
      conditions.push(eq(sessions.resourceId, tableId));
    }

    const rows = await db
      .select({
        id: sessions.id,
        tenantId: sessions.tenantId,
        outletId: sessions.outletId,
        resourceId: sessions.resourceId,
        customerId: sessions.customerId,
        customerPhone: customers.phone,
        customerName: customers.name,
        tableName: resources.name,
        typeCode: resourceTypes.code,
        planName: pricingPlans.name,
        status: sessions.status,
        startedAt: sessions.startedAt,
        endedAt: sessions.endedAt,
        pausedTotalSec: sessions.pausedTotalSec,
        startedBy: sessions.startedBy,
        amountPaise: sessions.amountPaise,
        notes: sessions.notes,
        invoiceId: invoices.id,
        invoiceNo: invoices.invoiceNo,
        invoiceStatus: invoices.status,
        invoiceTotalPaise: invoices.totalPaise,
      })
      .from(sessions)
      .leftJoin(customers, eq(sessions.customerId, customers.id))
      .leftJoin(resources, eq(sessions.resourceId, resources.id))
      .leftJoin(resourceTypes, eq(resources.typeId, resourceTypes.id))
      .leftJoin(pricingPlans, eq(sessions.planId, pricingPlans.id))
      .leftJoin(invoices, eq(invoices.sessionId, sessions.id))
      .where(and(...conditions))
      .orderBy(desc(sessions.startedAt))
      .limit(200);

    let filtered = rows;
    if (query) {
      filtered = rows.filter(
        (s) =>
          (s.customerPhone || "").toLowerCase().includes(query) ||
          (s.customerName || "").toLowerCase().includes(query) ||
          s.id.toLowerCase().includes(query) ||
          (s.invoiceNo || "").toLowerCase().includes(query)
      );
    }

    const enriched = filtered.map((s) => {
      const start = s.startedAt.getTime();
      const end = s.endedAt ? s.endedAt.getTime() : Date.now();
      const durationMinutes = Math.max(
        1,
        Math.round((end - start) / 60000) - Math.round(s.pausedTotalSec / 60)
      );

      return {
        id: s.id,
        tenantId: s.tenantId,
        resourceId: s.resourceId,
        customerId: s.customerId,
        customerPhone: s.customerPhone || "",
        customerName: s.customerName || "Guest Gamer",
        planName:
          s.planName ||
          (s.notes?.includes("VIP Membership") ? "VIP Membership" : "Standard Hourly"),
        status: s.status,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt ? s.endedAt.toISOString() : null,
        startedBy: s.startedBy,
        tableName: s.tableName || "Table",
        typeCode: s.typeCode || "snooker",
        durationMinutes,
        invoiceId: s.invoiceId,
        invoiceNo: s.invoiceNo,
        invoiceStatus: s.invoiceStatus || (s.status === "paid" ? "paid" : "pending"),
        totalPaise: s.invoiceTotalPaise ?? s.amountPaise ?? 0,
      };
    });

    return NextResponse.json({ sessions: enriched });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
