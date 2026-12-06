import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, bookings, customers } from "@/lib/db";
import { getScopedDb } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { formatPaise } from "@/lib/utils";
import { z } from "zod";

const checkinSchema = z.object({
  bookingId: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("start:session_manual");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = checkinSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const [booking] = await db
      .select({
        id: bookings.id,
        tenantId: bookings.tenantId,
        resourceId: bookings.resourceId,
        customerId: bookings.customerId,
        bookingCode: bookings.bookingCode,
        advancePaise: bookings.advancePaise,
        status: bookings.status,
        paymentStatus: bookings.paymentStatus,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(bookings)
      .leftJoin(customers, eq(bookings.customerId, customers.id))
      .where(and(eq(bookings.tenantId, auth.tenantId), eq(bookings.id, parsed.data.bookingId)))
      .limit(1);

    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (booking.status !== "confirmed") {
      return NextResponse.json(
        { error: `Booking is currently '${booking.status}' and cannot check in` },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(auth.tenantId);
    const session = await scoped.startSession({
      resourceId: booking.resourceId,
      customerPhone: booking.customerPhone || "0000000000",
      customerName: booking.customerName || "Booked Gamer",
      startedBy: "staff",
      staffUserId: auth.session.userId,
      staffName: auth.session.name,
      notes: `Home Booking ${booking.bookingCode} • Advance Paid ${formatPaise(booking.advancePaise)}`,
    });

    await db
      .update(bookings)
      .set({ status: "checked_in" })
      .where(and(eq(bookings.tenantId, auth.tenantId), eq(bookings.id, booking.id)));

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to check in booking" },
      { status: 500 }
    );
  }
}
