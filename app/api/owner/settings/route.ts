import { NextResponse } from "next/server";
import crypto from "crypto";
import { eq, sql } from "drizzle-orm";
import { db, auditLog, tenants } from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";
import { z } from "zod";

const updateSettingsSchema = z.union([
  z.object({
    action: z.literal("rotate_kiosk_pin"),
  }),
  z.object({
    name: z.string().min(2).max(255).optional(),
    logoUrl: z.string().max(1_000_000).optional().nullable(),
    brandColor: z.string().max(32).optional().nullable(),
    upiVpa: z.string().min(3).max(128).optional(),
    gstin: z.string().max(32).optional().nullable(),
    invoicePrefix: z.string().min(2).max(16).optional(),
    gstRate: z.number().int().min(0).max(28).optional(),
  }),
]);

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
        logoUrl: tenant.logoUrl || "",
        brandColor: tenant.brandColor || "#8B5CF6",
        upiVpa: tenant.upiVpa || "ps07gaming@upi",
        gstin: tenant.gstin || "",
        gstRate: tenant.gstRate,
        invoicePrefix: tenant.invoicePrefix,
        kioskPin: tenant.kioskPin || "123456",
        kioskPairingVersion: tenant.kioskPairingVersion || 1,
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

    if ("action" in parsed.data && parsed.data.action === "rotate_kiosk_pin") {
      const nextPin = String(crypto.randomInt(100000, 999999));
      const [rotated] = await db
        .update(tenants)
        .set({
          kioskPin: nextPin,
          kioskPairingVersion: sql`${tenants.kioskPairingVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, auth.tenantId))
        .returning();

      if (!rotated) {
        return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
      }

      await db.insert(auditLog).values({
        tenantId: auth.tenantId,
        actorId: auth.session.userId,
        actorName: auth.session.name,
        actorRole: auth.session.role,
        action: "rotate_kiosk_pin",
        entity: "tenant",
        entityId: auth.tenantId,
        reason: `Rotated studio kiosk pairing PIN and invalidated older kiosk browser sessions (v${rotated.kioskPairingVersion})`,
      });

      return NextResponse.json({
        success: true,
        kioskPin: rotated.kioskPin,
        kioskPairingVersion: rotated.kioskPairingVersion,
      });
    }

    const billData = parsed.data as {
      name?: string;
      logoUrl?: string | null;
      brandColor?: string | null;
      upiVpa?: string;
      gstin?: string | null;
      invoicePrefix?: string;
      gstRate?: number;
    };

    const [updated] = await db
      .update(tenants)
      .set({
        ...(billData.name !== undefined && billData.name.trim() ? { name: billData.name.trim() } : {}),
        ...(billData.logoUrl !== undefined ? { logoUrl: billData.logoUrl?.trim() || null } : {}),
        ...(billData.brandColor !== undefined ? { brandColor: billData.brandColor?.trim() || "#8B5CF6" } : {}),
        ...(billData.upiVpa !== undefined ? { upiVpa: billData.upiVpa.trim() } : {}),
        ...(billData.gstin !== undefined ? { gstin: billData.gstin?.trim() || null } : {}),
        ...(billData.invoicePrefix !== undefined
          ? { invoicePrefix: billData.invoicePrefix.trim().toUpperCase() }
          : {}),
        ...(billData.gstRate !== undefined ? { gstRate: billData.gstRate } : {}),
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
