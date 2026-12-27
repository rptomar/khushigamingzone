import { NextResponse } from "next/server";
import { getScopedDb, resolvePublicTenantId } from "@/lib/db/scoped";
import { AVAILABLE_MEMBERSHIP_PLANS } from "@/lib/domain/pricing";
import { getPaymentProvider } from "@/lib/providers/payment";
import { z } from "zod";

export const runtime = "nodejs";

const vipOrderSchema = z.object({
  studio: z.string().optional(),
  tenantId: z.string().optional(),
  action: z.enum(["purchase", "recharge", "wallet_topup"]),
  phone: z.string().optional(),
  vipCode: z.string().optional(),
  customerName: z.string().optional(),
  planId: z.string().optional(),
  topupRupees: z.number().int().min(100).max(50000).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = vipOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid VIP/Recharge request" },
        { status: 400 }
      );
    }

    const tenantId = await resolvePublicTenantId({
      studio: parsed.data.studio,
      tenantId: parsed.data.tenantId,
    });
    const scoped = getScopedDb(tenantId);
    const tenant = await scoped.getTenant();

    let amountPaise = 0;
    let label = "";
    let resolvedVipCode = parsed.data.vipCode?.trim().toUpperCase() || "";

    if (parsed.data.action === "wallet_topup") {
      const normalizedPhone = (parsed.data.phone || "").replace(/\D/g, "").slice(-10);
      if (normalizedPhone.length !== 10) {
        return NextResponse.json({ error: "Valid 10-digit phone is required for wallet top-up" }, { status: 400 });
      }
      const rupees = parsed.data.topupRupees || 500;
      amountPaise = rupees * 100;
      label = `Wallet Top-Up ₹${rupees}`;
    } else {
      const plan =
        AVAILABLE_MEMBERSHIP_PLANS.find((p) => p.id === parsed.data.planId) ||
        AVAILABLE_MEMBERSHIP_PLANS[0];
      amountPaise = plan.pricePaise;
      label =
        parsed.data.action === "recharge"
          ? `Recharge ${plan.name}`
          : `New ${plan.name}`;

      if (parsed.data.action === "recharge") {
        if (!resolvedVipCode) {
          return NextResponse.json(
            { error: "VIP Unique ID is required to recharge an existing VIP Pass" },
            { status: 400 }
          );
        }
        const existingVip = await scoped.getMembershipByVipCode(resolvedVipCode);
        if (!existingVip) {
          return NextResponse.json(
            { error: `VIP Pass "${resolvedVipCode}" not found` },
            { status: 404 }
          );
        }
      } else {
        const normalizedPhone = (parsed.data.phone || "").replace(/\D/g, "").slice(-10);
        if (normalizedPhone.length !== 10) {
          return NextResponse.json(
            { error: "Valid 10-digit mobile number is required to buy a new VIP Pass" },
            { status: 400 }
          );
        }
      }
    }

    const orderRef = `ORD-${Date.now().toString().slice(-6)}`;
    const qrResult = await getPaymentProvider().createUpiQr({
      invoiceId: orderRef,
      invoiceNo: orderRef,
      amountPaise,
      upiVpa: tenant?.upiVpa || "ps07gaming@upi",
      merchantName: tenant?.name || "Gaming Studio",
      note: label,
    });

    return NextResponse.json({
      success: true,
      orderRef,
      action: parsed.data.action,
      amountPaise,
      label,
      planId: parsed.data.planId || AVAILABLE_MEMBERSHIP_PLANS[0].id,
      topupRupees: parsed.data.topupRupees,
      vipCode: resolvedVipCode || undefined,
      upiQrDataUrl: qrResult.qrDataUrl,
      upiDeepLink: qrResult.upiUri,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to generate payment QR" },
      { status: 500 }
    );
  }
}
