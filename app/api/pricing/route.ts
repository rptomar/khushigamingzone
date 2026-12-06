import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, auditLog, pricingPlans, resourceTypes } from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";

export async function GET() {
  try {
    const auth = await requireAuthSession("view:live_board");
    if (auth.errorResponse) return auth.errorResponse;

    const rows = await db
      .select({
        id: pricingPlans.id,
        tenantId: pricingPlans.tenantId,
        resourceTypeId: pricingPlans.resourceTypeId,
        resourceTypeCode: resourceTypes.code,
        name: pricingPlans.name,
        type: pricingPlans.type,
        ratePaise: pricingPlans.ratePaise,
        minChargePaise: pricingPlans.minChargePaise,
        billingIncrementMin: pricingPlans.billingIncrementMin,
        rounding: pricingPlans.rounding,
        graceMin: pricingPlans.graceMin,
        peakRules: pricingPlans.peakRules,
        active: pricingPlans.active,
      })
      .from(pricingPlans)
      .leftJoin(resourceTypes, eq(pricingPlans.resourceTypeId, resourceTypes.id))
      .where(and(eq(pricingPlans.tenantId, auth.tenantId), eq(pricingPlans.active, true)));

    return NextResponse.json({ plans: rows });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to load pricing plans" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("manage:pricing");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const [newPlan] = await db
      .insert(pricingPlans)
      .values({
        tenantId: auth.tenantId,
        resourceTypeId: body.resourceTypeId || null,
        name: body.name,
        type: body.type || "hourly",
        ratePaise: body.ratePaise,
        minChargePaise: body.minChargePaise ?? 5000,
        billingIncrementMin: body.billingIncrementMin ?? 15,
        rounding: body.rounding || "up",
        graceMin: body.graceMin ?? 3,
        peakRules: body.peakRules || {
          enabled: false,
          peakMultiplier: 1.25,
          startHour: 18,
          endHour: 23,
          days: [5, 6, 0],
        },
        active: true,
      })
      .returning();

    await db.insert(auditLog).values({
      tenantId: auth.tenantId,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "create_pricing_plan",
      entity: "pricing",
      entityId: newPlan.id,
      reason: `Created pricing plan '${newPlan.name}'`,
    });

    return NextResponse.json({ success: true, plan: newPlan });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to create plan" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireAuthSession("manage:pricing");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    if (!body.id) {
      return NextResponse.json({ error: "Plan id is required" }, { status: 400 });
    }

    const [updated] = await db
      .update(pricingPlans)
      .set({
        name: body.name,
        ratePaise: body.ratePaise,
        minChargePaise: body.minChargePaise,
        billingIncrementMin: body.billingIncrementMin,
        rounding: body.rounding,
        graceMin: body.graceMin,
        peakRules: body.peakRules,
      })
      .where(and(eq(pricingPlans.tenantId, auth.tenantId), eq(pricingPlans.id, body.id)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, plan: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to update plan" }, { status: 500 });
  }
}
