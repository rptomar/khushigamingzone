import { NextResponse } from "next/server";
import { getScopedDb, resolveDeviceByToken } from "@/lib/db/scoped";
import { and, eq } from "drizzle-orm";
import { db, customers, memberships } from "@/lib/db";
import { z } from "zod";

const startSessionSchema = z.object({
  phone: z.string().min(10).max(15),
  customerName: z.string().optional(),
  planId: z.string().optional(),
  planName: z.string().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const body = await req.json();
    const parsed = startSessionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid start parameters" }, { status: 400 });
    }

    const device = await resolveDeviceByToken(deviceToken);
    if (!device) {
      return NextResponse.json({ error: "Resource not found for device token" }, { status: 404 });
    }

    const scoped = getScopedDb(device.tenantId);

    // If customer chose VIP Membership, validate they actually have an active pass with minutes
    if (parsed.data.planName?.toLowerCase().includes("membership")) {
      const normalizedPhone = parsed.data.phone.replace(/\D/g, "").slice(-10);
      const [cust] = await db
        .select()
        .from(customers)
        .where(and(eq(customers.tenantId, device.tenantId), eq(customers.phone, normalizedPhone)))
        .limit(1);

      const [mem] = cust
        ? await db
            .select()
            .from(memberships)
            .where(
              and(
                eq(memberships.tenantId, device.tenantId),
                eq(memberships.customerId, cust.id),
                eq(memberships.status, "active")
              )
            )
            .limit(1)
        : [];

      if (!mem || mem.endsAt.getTime() <= Date.now() || mem.includedMinutes <= mem.usedMinutes) {
        return NextResponse.json(
          { error: "No active VIP membership pass with remaining hours found for this number. Please pick Standard Hourly." },
          { status: 400 }
        );
      }
    }

    const session = await scoped.startSession({
      resourceId: device.resourceId,
      customerPhone: parsed.data.phone,
      customerName: parsed.data.customerName,
      planId: parsed.data.planId,
      planName: parsed.data.planName,
      startedBy: "customer",
    });

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    const msg = err?.message || "Failed to start session";
    const isConflict =
      msg.includes("no longer available") ||
      msg.includes("currently") ||
      msg.includes("No active VIP");
    return NextResponse.json({ error: msg }, { status: isConflict ? 409 : 500 });
  }
}
