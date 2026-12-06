import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  auditLog,
  customers,
  memberships,
  pricingPlans,
  wallets,
} from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";
import { formatPaise } from "@/lib/utils";

export const runtime = "nodejs";

const AVAILABLE_PLANS = [
  {
    id: "plan-vip-gold-30",
    name: "VIP Gold Snooker Pass (30 Hours)",
    includedHours: 30,
    pricePaise: 600000,
    validityDays: 60,
    gameType: "snooker",
  },
  {
    id: "plan-pool-pro-20",
    name: "8-Ball Pool Master Pass (20 Hours)",
    includedHours: 20,
    pricePaise: 350000,
    validityDays: 45,
    gameType: "pool",
  },
  {
    id: "plan-ps5-weekend-15",
    name: "PS5 Lounge Gamer Pass (15 Hours)",
    includedHours: 15,
    pricePaise: 250000,
    validityDays: 30,
    gameType: "ps5",
  },
  {
    id: "plan-starter-pack-10",
    name: "All-Rounder Starter Pack (10 Hours)",
    includedHours: 10,
    pricePaise: 180000,
    validityDays: 30,
    gameType: "all",
  },
];

export async function GET() {
  try {
    const auth = await requireAuthSession("view:reports");
    if (auth.errorResponse) return auth.errorResponse;

    const rows = await db
      .select({
        id: memberships.id,
        tenantId: memberships.tenantId,
        customerId: memberships.customerId,
        customerName: customers.name,
        customerPhone: customers.phone,
        planId: memberships.planId,
        name: memberships.name,
        startsAt: memberships.startsAt,
        endsAt: memberships.endsAt,
        includedMinutes: memberships.includedMinutes,
        usedMinutes: memberships.usedMinutes,
        status: memberships.status,
        createdAt: memberships.createdAt,
      })
      .from(memberships)
      .leftJoin(customers, eq(memberships.customerId, customers.id))
      .where(eq(memberships.tenantId, auth.tenantId))
      .orderBy(memberships.status, desc(memberships.createdAt));

    const now = Date.now();
    const enriched = rows.map((m) => {
      const remainingMinutes = Math.max(0, m.includedMinutes - m.usedMinutes);
      const remainingHours = (remainingMinutes / 60).toFixed(1);
      const totalHours = (m.includedMinutes / 60).toFixed(1);
      const usagePercent = Math.min(100, Math.round((m.usedMinutes / (m.includedMinutes || 1)) * 100));

      const endsTime = m.endsAt.getTime();
      const daysRemaining = Math.max(0, Math.ceil((endsTime - now) / 86400000));
      const isExpiringSoon = m.status === "active" && daysRemaining <= 7;

      return {
        id: m.id,
        tenantId: m.tenantId,
        customerId: m.customerId,
        customerName: m.customerName || "VIP Gamer",
        customerPhone: m.customerPhone || "",
        planId: m.planId,
        name: m.name,
        startsAt: m.startsAt.toISOString(),
        endsAt: m.endsAt.toISOString(),
        includedMinutes: m.includedMinutes,
        usedMinutes: m.usedMinutes,
        status: m.status,
        createdAt: m.createdAt.toISOString(),
        remainingMinutes,
        remainingHours,
        totalHours,
        usagePercent,
        daysRemaining,
        isExpiringSoon,
      };
    });

    return NextResponse.json({
      memberships: enriched,
      availablePlans: AVAILABLE_PLANS,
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
    const { customerPhone, customerName, planId } = body;

    if (!customerPhone) {
      return NextResponse.json({ error: "Customer phone is required" }, { status: 400 });
    }

    const normalizedPhone = String(customerPhone).replace(/\D/g, "").slice(-10);
    const selectedPlan = AVAILABLE_PLANS.find((p) => p.id === planId) || AVAILABLE_PLANS[0];

    // Ensure matching pricingPlans record exists for FK constraint
    const [existingPlan] = await db
      .select()
      .from(pricingPlans)
      .where(and(eq(pricingPlans.tenantId, auth.tenantId), eq(pricingPlans.id, selectedPlan.id)))
      .limit(1);

    if (!existingPlan) {
      await db
        .insert(pricingPlans)
        .values({
          id: selectedPlan.id,
          tenantId: auth.tenantId,
          name: selectedPlan.name,
          type: "membership",
          ratePaise: selectedPlan.pricePaise,
          minChargePaise: 0,
          billingIncrementMin: 1,
          rounding: "none",
          graceMin: 0,
          active: true,
        })
        .onConflictDoNothing();
    }

    let [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, auth.tenantId), eq(customers.phone, normalizedPhone)))
      .limit(1);

    if (!customer) {
      const custId = `cust-${crypto.randomUUID()}`;
      const [inserted] = await db
        .insert(customers)
        .values({
          id: custId,
          tenantId: auth.tenantId,
          phone: normalizedPhone,
          name: customerName || "VIP Gamer",
          totalSpentPaise: selectedPlan.pricePaise,
          visits: 1,
        })
        .returning();
      customer = inserted;

      await db
        .insert(wallets)
        .values({
          tenantId: auth.tenantId,
          customerId: custId,
          balancePaise: 0,
        })
        .onConflictDoNothing();
    } else {
      const nextName =
        customerName && customer.name === "VIP Gamer" ? customerName : customer.name;
      const [updated] = await db
        .update(customers)
        .set({
          totalSpentPaise: sql`${customers.totalSpentPaise} + ${selectedPlan.pricePaise}`,
          name: nextName,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, customer.id))
        .returning();
      customer = updated;
    }

    const now = new Date();
    const endsAt = new Date(now.getTime() + selectedPlan.validityDays * 86400000);

    const [newMembership] = await db
      .insert(memberships)
      .values({
        tenantId: auth.tenantId,
        customerId: customer.id,
        planId: selectedPlan.id,
        name: selectedPlan.name,
        startsAt: now,
        endsAt,
        includedMinutes: selectedPlan.includedHours * 60,
        usedMinutes: 0,
        status: "active",
        createdAt: now,
      })
      .returning();

    await db.insert(auditLog).values({
      tenantId: auth.tenantId,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "issue_membership_pass",
      entity: "membership",
      entityId: newMembership.id,
      reason: `Issued ${selectedPlan.name} to ${customer.phone} for ${formatPaise(selectedPlan.pricePaise)}`,
      createdAt: now,
    });

    return NextResponse.json({
      success: true,
      membership: {
        ...newMembership,
        customerName: customer.name,
        customerPhone: customer.phone,
        startsAt: newMembership.startsAt.toISOString(),
        endsAt: newMembership.endsAt.toISOString(),
        createdAt: newMembership.createdAt.toISOString(),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
