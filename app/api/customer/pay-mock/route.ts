import { NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  db,
  auditLog,
  bookings,
  customers,
  memberships,
  pricingPlans,
  wallets,
  walletTransactions,
} from "@/lib/db";
import { generateVipCode, getScopedDb, resolvePublicTenantId } from "@/lib/db/scoped";
import { AVAILABLE_MEMBERSHIP_PLANS } from "@/lib/domain/pricing";
import { formatPaise } from "@/lib/utils";
import { z } from "zod";

export const runtime = "nodejs";

const payMockSchema = z.object({
  studio: z.string().optional(),
  tenantId: z.string().optional(),
  kind: z.enum(["booking", "vip_purchase", "vip_recharge", "wallet_topup", "food_order"]),
  bookingId: z.string().optional(),
  invoiceId: z.string().optional(),
  phone: z.string().optional(),
  customerName: z.string().optional(),
  vipCode: z.string().optional(),
  planId: z.string().optional(),
  topupRupees: z.number().int().min(100).max(50000).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = payMockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payment payload" },
        { status: 400 }
      );
    }

    const tenantId = await resolvePublicTenantId({
      studio: parsed.data.studio,
      tenantId: parsed.data.tenantId,
    });
    const now = new Date();
    const upiRef = `UPI-HOME-${crypto.randomInt(100000, 999999)}`;

    // 0. Pay Home Society Food Delivery Invoice via Online UPI
    if (parsed.data.kind === "food_order") {
      if (!parsed.data.invoiceId) {
        return NextResponse.json({ error: "invoiceId is required" }, { status: 400 });
      }
      const scoped = getScopedDb(tenantId);
      const settled = await scoped.markPaymentReceived({
        invoiceId: parsed.data.invoiceId,
        method: "upi",
        receivedBy: "Customer Online UPI",
        actorId: "customer_portal",
        actorRole: "customer",
        providerRef: upiRef,
        notes: "Paid online from Customer Portal for society food delivery",
      });
      return NextResponse.json({
        success: true,
        kind: "food_order",
        invoice: settled.invoice,
        upiRef,
      });
    }

    // 1. Confirm Advance-Paid Table Booking
    if (parsed.data.kind === "booking") {
      if (!parsed.data.bookingId) {
        return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
      }

      const [updated] = await db
        .update(bookings)
        .set({
          paymentStatus: "paid",
          status: "confirmed",
          upiRef,
        })
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            eq(bookings.id, parsed.data.bookingId)
          )
        )
        .returning();

      if (!updated) {
        return NextResponse.json({ error: "Booking not found" }, { status: 404 });
      }

      await db
        .update(customers)
        .set({
          totalSpentPaise: sql`${customers.totalSpentPaise} + ${updated.advancePaise}`,
          updatedAt: now,
        })
        .where(eq(customers.id, updated.customerId));

      await db.insert(auditLog).values({
        tenantId,
        actorId: updated.customerId,
        actorName: "Customer Portal",
        actorRole: "customer",
        action: "confirm_home_booking",
        entity: "booking",
        entityId: updated.id,
        reason: `Online advance UPI payment ${formatPaise(updated.advancePaise)} (${upiRef}) for ${updated.bookingCode}`,
        createdAt: now,
      });

      return NextResponse.json({
        success: true,
        kind: "booking",
        booking: {
          ...updated,
          slotStart: updated.slotStart.toISOString(),
          createdAt: updated.createdAt.toISOString(),
        },
        upiRef,
      });
    }

    // 2. Wallet Top-Up from Home
    if (parsed.data.kind === "wallet_topup") {
      const normalizedPhone = (parsed.data.phone || "").replace(/\D/g, "").slice(-10);
      if (normalizedPhone.length !== 10) {
        return NextResponse.json({ error: "Valid 10-digit mobile number required" }, { status: 400 });
      }
      const amountPaise = (parsed.data.topupRupees || 500) * 100;

      let [cust] = await db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.tenantId, tenantId),
            eq(customers.phone, normalizedPhone)
          )
        )
        .limit(1);

      if (!cust) {
        const custId = crypto.randomUUID();
        const [inserted] = await db
          .insert(customers)
          .values({
            id: custId,
            tenantId,
            phone: normalizedPhone,
            name: parsed.data.customerName?.trim() || `Gamer ${normalizedPhone.slice(-4)}`,
            totalSpentPaise: amountPaise,
            visits: 0,
          })
          .returning();
        cust = inserted;
      }

      let [wallet] = await db
        .select()
        .from(wallets)
        .where(
          and(eq(wallets.tenantId, tenantId), eq(wallets.customerId, cust.id))
        )
        .limit(1);

      if (!wallet) {
        const [insertedWallet] = await db
          .insert(wallets)
          .values({
            tenantId,
            customerId: cust.id,
            balancePaise: amountPaise,
            updatedAt: now,
          })
          .returning();
        wallet = insertedWallet;
      } else {
        const [updatedWallet] = await db
          .update(wallets)
          .set({
            balancePaise: sql`${wallets.balancePaise} + ${amountPaise}`,
            updatedAt: now,
          })
          .where(eq(wallets.id, wallet.id))
          .returning();
        wallet = updatedWallet || wallet;
      }

      if (wallet) {
        await db.insert(walletTransactions).values({
          tenantId,
          walletId: wallet.id,
          type: "credit",
          amountPaise,
          description: `Home Portal UPI Wallet Top-up (${upiRef})`,
          referenceId: upiRef,
          createdAt: now,
        });
      }

      return NextResponse.json({
        success: true,
        kind: "wallet_topup",
        balancePaise: wallet?.balancePaise || amountPaise,
        upiRef,
      });
    }

    // 3. Purchase New VIP Pass OR Recharge Existing VIP Pass
    const plan =
      AVAILABLE_MEMBERSHIP_PLANS.find((p) => p.id === parsed.data.planId) ||
      AVAILABLE_MEMBERSHIP_PLANS[0];

    await db
      .insert(pricingPlans)
      .values({
        id: `${plan.id}-${tenantId.slice(0, 8)}`,
        tenantId,
        name: plan.name,
        type: "membership",
        ratePaise: plan.pricePaise,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        active: true,
      })
      .onConflictDoNothing();

    if (parsed.data.kind === "vip_recharge") {
      const vipCode = (parsed.data.vipCode || "").trim().toUpperCase();
      if (!vipCode) {
        return NextResponse.json({ error: "VIP Unique ID required for recharge" }, { status: 400 });
      }
      const scoped = getScopedDb(tenantId);
      const existing = await scoped.getMembershipByVipCode(vipCode);
      if (!existing) {
        return NextResponse.json({ error: `VIP Pass ${vipCode} not found` }, { status: 404 });
      }

      const addedMinutes = plan.includedHours * 60;
      const baseEnd = Math.max(now.getTime(), new Date(existing.endsAt).getTime());
      const newEndsAt = new Date(baseEnd + plan.validityDays * 86400000);

      const [updatedMem] = await db
        .update(memberships)
        .set({
          includedMinutes: sql`${memberships.includedMinutes} + ${addedMinutes}`,
          endsAt: newEndsAt,
          status: "active",
        })
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, existing.id)))
        .returning();

      await db
        .update(customers)
        .set({
          totalSpentPaise: sql`${customers.totalSpentPaise} + ${plan.pricePaise}`,
          updatedAt: now,
        })
        .where(eq(customers.id, existing.customerId));

      await db.insert(auditLog).values({
        tenantId,
        actorId: existing.customerId,
        actorName: existing.customerName,
        actorRole: "customer",
        action: "recharge_vip_pass",
        entity: "membership",
        entityId: existing.id,
        reason: `Customer Portal recharged ${vipCode} (+${plan.includedHours}h) via ${upiRef}`,
        createdAt: now,
      });

      return NextResponse.json({
        success: true,
        kind: "vip_recharge",
        vipCode,
        membership: {
          ...updatedMem,
          remainingMinutes: Math.max(0, updatedMem.includedMinutes - updatedMem.usedMinutes),
          endsAt: updatedMem.endsAt.toISOString(),
        },
        upiRef,
      });
    }

    // 4. Purchase Brand New VIP Pass from Home
    const normalizedPhone = (parsed.data.phone || "").replace(/\D/g, "").slice(-10);
    if (normalizedPhone.length !== 10) {
      return NextResponse.json({ error: "Valid 10-digit phone required" }, { status: 400 });
    }

    let [customer] = await db
      .select()
      .from(customers)
      .where(
        and(eq(customers.tenantId, tenantId), eq(customers.phone, normalizedPhone))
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
          name: parsed.data.customerName?.trim() || `VIP Gamer ${normalizedPhone.slice(-4)}`,
          totalSpentPaise: plan.pricePaise,
          visits: 0,
        })
        .returning();
      customer = inserted;
      await db
        .insert(wallets)
        .values({ tenantId, customerId: custId, balancePaise: 0 })
        .onConflictDoNothing();
    } else {
      await db
        .update(customers)
        .set({
          totalSpentPaise: sql`${customers.totalSpentPaise} + ${plan.pricePaise}`,
          updatedAt: now,
        })
        .where(eq(customers.id, customer.id));
    }

    let vipCode = generateVipCode();
    for (let i = 0; i < 4; i++) {
      const [dup] = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(eq(memberships.vipCode, vipCode))
        .limit(1);
      if (!dup) break;
      vipCode = generateVipCode();
    }

    const planRowId = `${plan.id}-${tenantId.slice(0, 8)}`;
    const [createdMem] = await db
      .insert(memberships)
      .values({
        tenantId,
        customerId: customer.id,
        planId: planRowId,
        vipCode,
        name: plan.name,
        startsAt: now,
        endsAt: new Date(now.getTime() + plan.validityDays * 86400000),
        includedMinutes: plan.includedHours * 60,
        usedMinutes: 0,
        status: "active",
        createdAt: now,
      })
      .returning();

    await db.insert(auditLog).values({
      tenantId,
      actorId: customer.id,
      actorName: customer.name,
      actorRole: "customer",
      action: "purchase_vip_pass_online",
      entity: "membership",
      entityId: createdMem.id,
      reason: `Customer Portal purchased ${plan.name} (${vipCode}) via ${upiRef}`,
      createdAt: now,
    });

    return NextResponse.json({
      success: true,
      kind: "vip_purchase",
      vipCode,
      membership: {
        ...createdMem,
        remainingMinutes: createdMem.includedMinutes,
        endsAt: createdMem.endsAt.toISOString(),
      },
      upiRef,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Payment confirmation failed" },
      { status: 500 }
    );
  }
}
