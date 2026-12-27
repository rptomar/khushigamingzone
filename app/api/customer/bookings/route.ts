import { NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, bookings, customers, wallets } from "@/lib/db";
import { getScopedDb, resolvePublicTenantId } from "@/lib/db/scoped";
import { getPaymentProvider } from "@/lib/providers/payment";
import { z } from "zod";

export const runtime = "nodejs";

const bookingSchema = z.object({
  studio: z.string().optional(),
  tenantId: z.string().optional(),
  phone: z.string().min(10).max(15),
  customerName: z.string().optional(),
  resourceId: z.string().min(1),
  slotStart: z.string().min(1),
  durationMinutes: z.number().int().min(30).max(360).default(60),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = bookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid booking details" },
        { status: 400 }
      );
    }

    const normalizedPhone = parsed.data.phone.replace(/\D/g, "").slice(-10);
    if (normalizedPhone.length !== 10) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit mobile number" },
        { status: 400 }
      );
    }

    const slotStartDate = new Date(parsed.data.slotStart);
    if (isNaN(slotStartDate.getTime())) {
      return NextResponse.json({ error: "Invalid slot date/time" }, { status: 400 });
    }

    const tenantId = await resolvePublicTenantId({
      studio: parsed.data.studio,
      tenantId: parsed.data.tenantId,
    });
    const scoped = getScopedDb(tenantId);
    const [resource, tenant, outlet] = await Promise.all([
      scoped.getResourceById(parsed.data.resourceId),
      scoped.getTenant(),
      scoped.getDefaultOutlet(),
    ]);

    if (!resource) {
      return NextResponse.json({ error: "Selected table/station not found" }, { status: 404 });
    }
    if (resource.status === "maintenance") {
      return NextResponse.json(
        { error: "Selected table is currently under maintenance" },
        { status: 400 }
      );
    }

    // Prevent overlapping confirmed bookings on the same table
    const slotEndMs = slotStartDate.getTime() + parsed.data.durationMinutes * 60 * 1000;
    const existingBookings = await db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.tenantId, tenantId),
          eq(bookings.resourceId, resource.id),
          inArray(bookings.status, ["confirmed", "checked_in"])
        )
      );

    for (const eb of existingBookings) {
      const ebStart = eb.slotStart.getTime();
      const ebEnd = ebStart + eb.durationMinutes * 60 * 1000;
      if (slotStartDate.getTime() < ebEnd && slotEndMs > ebStart) {
        return NextResponse.json(
          { error: `Slot overlaps with existing booking ${eb.bookingCode} on ${resource.name}. Please choose another time or table.` },
          { status: 409 }
        );
      }
    }

    // Upsert customer
    let [customer] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, tenantId),
          eq(customers.phone, normalizedPhone)
        )
      )
      .limit(1);

    if (!customer) {
      const custId = crypto.randomUUID();
      const [inserted] = await db
        .insert(customers)
        .values({
          id: custId,
          tenantId,
          phone: normalizedPhone,
          name: parsed.data.customerName?.trim() || `Gamer ${normalizedPhone.slice(-4)}`,
          totalSpentPaise: 0,
          visits: 0,
        })
        .returning();
      customer = inserted;

      await db
        .insert(wallets)
        .values({
          tenantId,
          customerId: custId,
          balancePaise: 0,
        })
        .onConflictDoNothing();
    } else if (parsed.data.customerName?.trim()) {
      const [updated] = await db
        .update(customers)
        .set({ name: parsed.data.customerName.trim(), updatedAt: new Date() })
        .where(eq(customers.id, customer.id))
        .returning();
      if (updated) customer = updated;
    }

    const totalEstimatePaise = Math.round(
      resource.hourlyRatePaise * (parsed.data.durationMinutes / 60)
    );
    // 25% advance payment (minimum ₹50 = 5000 paise) to reserve table from home
    const advancePaise = Math.max(5000, Math.round(totalEstimatePaise * 0.25));
    const bookingCode = `BK-${crypto.randomInt(10000, 99999)}`;
    const bookingId = crypto.randomUUID();

    const [created] = await db
      .insert(bookings)
      .values({
        id: bookingId,
        tenantId,
        outletId: outlet?.id || resource.outletId,
        resourceId: resource.id,
        customerId: customer.id,
        bookingCode,
        slotStart: slotStartDate,
        durationMinutes: parsed.data.durationMinutes,
        advancePaise,
        totalEstimatePaise,
        paymentStatus: "pending",
        status: "pending_payment",
        notes: parsed.data.notes || null,
      })
      .returning();

    const qrResult = await getPaymentProvider().createUpiQr({
      invoiceId: bookingId,
      invoiceNo: bookingCode,
      amountPaise: advancePaise,
      upiVpa: tenant?.upiVpa || "ps07gaming@upi",
      merchantName: tenant?.name || "Gaming Studio",
      note: `Advance Booking ${resource.name} (${bookingCode})`,
    });

    return NextResponse.json({
      success: true,
      booking: {
        ...created,
        resourceName: resource.name,
        slotStart: created.slotStart.toISOString(),
        createdAt: created.createdAt.toISOString(),
      },
      upiQrDataUrl: qrResult.qrDataUrl,
      upiDeepLink: qrResult.upiUri,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to create table booking" },
      { status: 500 }
    );
  }
}
