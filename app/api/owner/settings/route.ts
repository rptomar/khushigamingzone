import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, auditLog, tenants } from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";
import { z } from "zod";

const updateSettingsSchema = z.object({
  upiVpa: z.string().min(3).max(128),
  gstin: z.string().max(32).optional().nullable(),
  invoicePrefix: z.string().min(2).max(16),
  gstRate: z.number().int().min(0).max(28).optional(),
});

export async function GET() {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, auth.tenantId))
      .limit(1);

    if (!tenant) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    return NextResponse.json({
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        upiVpa: tenant.upiVpa || "ps07gaming@upi",
        gstin: tenant.gstin || "",
        gstRate: tenant.gstRate,
        invoicePrefix: tenant.invoicePrefix,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireAuthSession("manage:outlets");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid billing configuration" }, { status: 400 });
    }

    const [updated] = await db
      .update(tenants)
      .set({
        upiVpa: parsed.data.upiVpa.trim(),
        gstin: parsed.data.gstin?.trim() || null,
        invoicePrefix: parsed.data.invoicePrefix.trim().toUpperCase(),
        ...(parsed.data.gstRate !== undefined ? { gstRate: parsed.data.gstRate } : {}),
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, auth.tenantId))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    await db.insert(auditLog).values({
      tenantId: auth.tenantId,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "update_billing_settings",
      entity: "tenant",
      entityId: auth.tenantId,
      reason: `Updated UPI VPA to ${updated.upiVpa}, Prefix to ${updated.invoicePrefix}`,
    });

    return NextResponse.json({ success: true, tenant: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
