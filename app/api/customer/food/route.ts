import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, customers, foodOrders, invoices, memberships, wallets } from "@/lib/db";
import { getScopedDb, resolvePublicTenantId } from "@/lib/db/scoped";
import { getPaymentProvider } from "@/lib/providers/payment";

export const runtime = "nodejs";

const homeFoodSchema = z.object({
  studio: z.string().optional(),
  tenantId: z.string().optional(),
  phone: z.string().optional(),
  vipCode: z.string().optional(),
  customerName: z.string().min(2, "Please enter your name").max(80),
  flatNo: z.string().min(1, "Enter Flat / House No.").max(64),
  societyName: z.string().min(2, "Enter Society / Apartment Name").max(128),
  area: z.string().min(2, "Enter Area / Sector / Locality").max(128),
  landmark: z.string().max(160).optional(),
  liveLat: z.string().max(32).optional(),
  liveLng: z.string().max(32).optional(),
  notes: z.string().max(240).optional(),
  paymentMethod: z.enum(["upi", "cod"]).default("upi"),
  items: z
    .array(
      z.object({
        foodItemId: z.string().min(1),
        qty: z.number().int().min(1).max(20),
      })
    )
    .min(1, "Select at least 1 food item"),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = homeFoodSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid delivery order details" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const tenantId = await resolvePublicTenantId({
      studio: d.studio,
      tenantId: d.tenantId,
    });
    const scoped = getScopedDb(tenantId);
    const tenant = await scoped.getTenant();
    if (!tenant?.foodEnabled) {
      return NextResponse.json(
        { error: "Food & Society Delivery ordering is currently disabled" },
        { status: 403 }
      );
    }

    // Resolve customer via VIP Code or Mobile Number
    let customer: typeof customers.$inferSelect | null = null;
    if (d.vipCode?.trim()) {
      const vipMem = await scoped.getMembershipByVipCode(d.vipCode.trim().toUpperCase());
      if (vipMem) {
        const [c] = await db
          .select()
          .from(customers)
          .where(and(eq(customers.tenantId, tenantId), eq(customers.id, vipMem.customerId)))
          .limit(1);
        if (c) customer = c;
      }
    }

    const cleanPhone = (d.phone || "").replace(/\D/g, "").slice(-10);
    if (!customer) {
      if (cleanPhone.length !== 10) {
        return NextResponse.json(
          { error: "Please enter a valid 10-digit mobile number" },
          { status: 400 }
        );
      }
      const [existing] = await db
        .select()
        .from(customers)
        .where(and(eq(customers.tenantId, tenantId), eq(customers.phone, cleanPhone)))
        .limit(1);

      if (existing) {
        customer = existing;
      } else {
        const cid = crypto.randomUUID();
        const [inserted] = await db
          .insert(customers)
          .values({
            id: cid,
            tenantId,
            phone: cleanPhone,
            name: d.customerName.trim(),
            totalSpentPaise: 0,
            visits: 0,
          })
          .returning();
        customer = inserted;
        await db
          .insert(wallets)
          .values({ tenantId, customerId: cid, balancePaise: 0 })
          .onConflictDoNothing();
      }
    }

    // 1. Place KOT in Kitchen Display System immediately
    const order = await scoped.createFoodOrder({
      orderType: "home_delivery",
      resourceId: null,
      customerId: customer.id,
      customerPhone: customer.phone,
      customerName: d.customerName.trim(),
      placedBy: "customer_portal",
      items: d.items,
      notes: d.notes,
      delivery: {
        flatNo: d.flatNo.trim(),
        society: d.societyName.trim(),
        area: d.area.trim(),
        landmark: d.landmark?.trim(),
        lat: d.liveLat?.trim(),
        lng: d.liveLng?.trim(),
      },
    });

    // 2. Generate Food Delivery GST Invoice
    const outlet = await scoped.getDefaultOutlet();
    const outletId = outlet?.id || "outlet-kgz-mall-001";
    const prefix = tenant.invoicePrefix || "PS07";
    const now = new Date();
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoices)
      .where(eq(invoices.tenantId, tenantId));

    const invoiceId = crypto.randomUUID();
    let invoiceNo = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const seq = (count || 0) + 1001 + attempt;
      const candidate = `${prefix}-DEL-${now.getFullYear()}-${String(seq).padStart(4, "0")}${
        attempt > 0 ? `-${attempt}` : ""
      }`;
      try {
        await db.insert(invoices).values({
          id: invoiceId,
          tenantId,
          outletId,
          sessionId: null,
          customerId: customer.id,
          invoiceNo: candidate,
          subtotalPaise: order.subtotalPaise,
          gstRate: 0,
          gstPaise: order.taxPaise,
          gamingSubtotalPaise: 0,
          gamingGstPaise: 0,
          foodSubtotalPaise: order.subtotalPaise,
          foodGstPaise: order.taxPaise,
          foodOrderIds: [order.id],
          discountPaise: 0,
          totalPaise: order.totalPaise,
          status: "issued",
          pdfUrl: `/api/invoices/${invoiceId}/pdf`,
          issuedAt: now,
          createdAt: now,
        });
        invoiceNo = candidate;
        break;
      } catch (err) {
        if (attempt === 4) throw err;
      }
    }

    await db
      .update(foodOrders)
      .set({ invoiceId, updatedAt: now })
      .where(and(eq(foodOrders.tenantId, tenantId), inArray(foodOrders.id, [order.id])));

    let upiQrDataUrl: string | null = null;
    let upiDeepLink: string | null = null;
    if (d.paymentMethod === "upi") {
      const paymentProvider = getPaymentProvider();
      const qr = await paymentProvider.createUpiQr({
        invoiceId,
        invoiceNo,
        amountPaise: order.totalPaise,
        upiVpa: tenant.upiVpa || "ps07gaming@upi",
        merchantName: tenant.name || "Gaming Studio",
        note: `Society Food ${order.kotNo}`,
      });
      upiQrDataUrl = qr.qrDataUrl;
      upiDeepLink = qr.upiUri;
    }

    return NextResponse.json(
      {
        success: true,
        order: { ...order, invoiceId },
        invoice: {
          id: invoiceId,
          invoiceNo,
          subtotalPaise: order.subtotalPaise,
          taxPaise: order.taxPaise,
          totalPaise: order.totalPaise,
        },
        paymentMethod: d.paymentMethod,
        upiQrDataUrl,
        upiDeepLink,
        message: `${order.kotNo} received by Kitchen! Delivery to ${d.flatNo}, ${d.societyName}.`,
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to place society delivery order" },
      { status: 400 }
    );
  }
}
