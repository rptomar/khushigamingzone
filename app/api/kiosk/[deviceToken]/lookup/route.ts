import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, customers, memberships } from "@/lib/db";
import { getScopedDb, resolveAuthorizedKioskDevice } from "@/lib/db/scoped";
import { buildUnpairedKioskResponse } from "@/lib/auth/kiosk";
import { z } from "zod";

const lookupSchema = z.object({
  mode: z.enum(["phone", "vip"]),
  phone: z.string().optional(),
  vipCode: z.string().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const body = await req.json();
    const parsed = lookupSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid lookup request" }, { status: 400 });
    }

    const authCheck = await resolveAuthorizedKioskDevice(deviceToken);
    if (authCheck.status === "not_found") {
      return NextResponse.json({ error: "Device token not found or revoked" }, { status: 404 });
    }
    if (authCheck.status === "unpaired") {
      return buildUnpairedKioskResponse();
    }
    const device = authCheck.device;

    const scoped = getScopedDb(device.tenantId);

    if (parsed.data.mode === "vip") {
      const vipCode = parsed.data.vipCode?.trim().toUpperCase() || "";
      if (!vipCode) {
        return NextResponse.json({ error: "Please enter your VIP Unique ID" }, { status: 400 });
      }

      const mem = await scoped.getMembershipByVipCode(vipCode);
      if (!mem) {
        return NextResponse.json(
          { error: `No VIP Pass found with Unique ID "${vipCode}". Check your pass or use Mobile Number.` },
          { status: 404 }
        );
      }
      if (mem.status !== "active" || new Date(mem.endsAt).getTime() <= Date.now()) {
        return NextResponse.json(
          { error: `VIP Pass ${mem.vipCode} has expired. Please recharge in Customer Portal.` },
          { status: 400 }
        );
      }
      if (mem.remainingMinutes <= 0) {
        return NextResponse.json(
          { error: `VIP Pass ${mem.vipCode} has 0 minutes left. Please recharge in Customer Portal.` },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        mode: "vip",
        canUseVipPass: true,
        customerName: mem.customerName,
        phone: mem.customerPhone,
        vipCode: mem.vipCode,
        activeMembership: {
          id: mem.id,
          vipCode: mem.vipCode,
          name: mem.planName,
          remainingMinutes: mem.remainingMinutes,
          endsAt: mem.endsAt,
        },
      });
    }

    // Phone mode: direct start (no OTP), VIP Pass intentionally locked to prevent phone-number misuse
    const normalizedPhone = (parsed.data.phone || "").replace(/\D/g, "").slice(-10);
    if (normalizedPhone.length !== 10) {
      return NextResponse.json({ error: "Please enter a valid 10-digit mobile number" }, { status: 400 });
    }

    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, device.tenantId), eq(customers.phone, normalizedPhone)))
      .limit(1);

    let hasVipOnAccount = false;
    if (customer) {
      const [mem] = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.tenantId, device.tenantId),
            eq(memberships.customerId, customer.id),
            eq(memberships.status, "active")
          )
        )
        .limit(1);
      hasVipOnAccount = Boolean(mem);
    }

    return NextResponse.json({
      success: true,
      mode: "phone",
      canUseVipPass: false,
      hasVipOnAccount,
      customerName: customer?.name || `Gamer ${normalizedPhone.slice(-4)}`,
      phone: normalizedPhone,
      activeMembership: null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Lookup failed" }, { status: 500 });
  }
}
