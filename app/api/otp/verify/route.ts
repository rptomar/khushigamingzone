import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getOtpProvider } from "@/lib/providers/otp";
import { resolveDeviceByToken } from "@/lib/db/scoped";
import { DEFAULT_TENANT_ID } from "@/lib/auth/session";
import { db, customers, memberships } from "@/lib/db";

const verifyOtpSchema = z.object({
  phone: z.string().min(10).max(15),
  code: z.string().length(6),
  deviceToken: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = verifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid OTP request parameters" },
        { status: 400 }
      );
    }

    let tenantId = DEFAULT_TENANT_ID;
    if (parsed.data.deviceToken) {
      const device = await resolveDeviceByToken(parsed.data.deviceToken);
      if (device) {
        tenantId = device.tenantId;
      }
    }

    const normalizedPhone = parsed.data.phone.replace(/\D/g, "").slice(-10);
    const provider = getOtpProvider();
    const result = await provider.verifyOtp(normalizedPhone, parsed.data.code, tenantId);

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    // Look up customer & active VIP membership to enrich kiosk plan picker
    let activeMembership: { id: string; name: string; remainingMinutes: number } | null = null;
    const [cust] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.phone, normalizedPhone)))
      .limit(1);

    if (cust) {
      const [mem] = await db
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.tenantId, tenantId),
            eq(memberships.customerId, cust.id),
            eq(memberships.status, "active")
          )
        )
        .limit(1);

      if (mem && mem.endsAt.getTime() > Date.now() && mem.includedMinutes > mem.usedMinutes) {
        activeMembership = {
          id: mem.id,
          name: mem.name,
          remainingMinutes: mem.includedMinutes - mem.usedMinutes,
        };
      }
    }

    return NextResponse.json({
      success: true,
      message: "Phone verified successfully",
      customerName: cust?.name || null,
      activeMembership,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to verify OTP" },
      { status: 500 }
    );
  }
}
