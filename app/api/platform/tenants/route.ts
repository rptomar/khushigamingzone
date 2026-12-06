import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import crypto from "crypto";
import {
  db,
  auditLog,
  devices,
  outlets,
  resources,
  resourceTypes,
  saasPlans,
  saasSubscriptions,
  tenants,
  users,
} from "@/lib/db";
import { hashPassword } from "@/lib/auth/jwt";
import { requireAuthSession, DEFAULT_TENANT_ID } from "@/lib/auth/session";
import { hashDeviceToken } from "@/lib/db/scoped";

export const runtime = "nodejs";

export async function GET() {
  try {
    const auth = await requireAuthSession("manage:tenants");
    if (auth.errorResponse) return auth.errorResponse;

    const [tenantRows, planRows, subRows, outletRows, resourceRows, ownerRows] = await Promise.all([
      db.select().from(tenants).orderBy(tenants.createdAt),
      db.select().from(saasPlans),
      db.select().from(saasSubscriptions),
      db.select().from(outlets),
      db.select().from(resources),
      db.select().from(users).where(eq(users.role, "owner")),
    ]);

    const planMap = new Map(planRows.map((p) => [p.id, p]));
    const subMap = new Map(subRows.map((s) => [s.tenantId, s]));

    const formatted = tenantRows.map((t) => {
      const sub = subMap.get(t.id);
      const plan = planMap.get(sub?.planId || t.planId || "");
      const tenantOutlets = outletRows.filter((o) => o.tenantId === t.id);
      const tenantResources = resourceRows.filter((r) => r.tenantId === t.id);
      const owner = ownerRows.find((u) => u.tenantId === t.id);

      const isMaster = t.id === DEFAULT_TENANT_ID;
      const monthlyFeePaise = isMaster ? 0 : plan?.pricePaise || 499900;

      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        planName: isMaster
          ? "Reseller HQ / Enterprise"
          : `${plan?.name || "Professional"} (₹${Math.round(monthlyFeePaise / 100).toLocaleString("en-IN")}/mo)`,
        monthlyFeePaise,
        outletsCount: tenantOutlets.length || 1,
        tablesCount: tenantResources.length || 0,
        ownerEmail: owner?.email || `owner@${t.slug}.com`,
        ownerPhone: owner?.phone || tenantOutlets[0]?.phone || "9876543210",
        city: tenantOutlets[0]?.address || "Delhi NCR",
        joinedAt: t.createdAt.toISOString(),
      };
    });

    const totalTenants = formatted.length;
    const activeTenants = formatted.filter((t) => t.status === "active").length;
    const totalOutlets = formatted.reduce((acc, t) => acc + t.outletsCount, 0);
    const totalTables = formatted.reduce((acc, t) => acc + t.tablesCount, 0);
    const mrrPaise = formatted.reduce(
      (acc, t) => acc + (t.status === "active" ? t.monthlyFeePaise : 0),
      0
    );
    const arrPaise = mrrPaise * 12;

    return NextResponse.json({
      tenants: formatted,
      metrics: {
        totalTenants,
        activeTenants,
        totalOutlets,
        totalTables,
        mrrPaise,
        arrPaise,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:tenants");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const {
      name,
      slug,
      tablesCount,
      planName,
      monthlyFeeRupees,
      ownerEmail,
      ownerPhone,
      city,
    } = body;

    if (!name || !slug) {
      return NextResponse.json({ error: "Tenant name and slug are required" }, { status: 400 });
    }

    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const tenantId = `tenant-${cleanSlug}-${Date.now().toString().slice(-4)}`;

    // Match SaaS plan
    const feePaise = (Number(monthlyFeeRupees) || 4999) * 100;
    const saasPlanId =
      feePaise >= 800000
        ? "plan-saas-enterprise"
        : feePaise >= 400000
        ? "plan-saas-pro"
        : "plan-saas-starter";

    const [createdTenant] = await db
      .insert(tenants)
      .values({
        id: tenantId,
        resellerId: "reseller-kgz-001",
        name,
        slug: cleanSlug,
        status: "active",
        planId: saasPlanId,
        upiVpa: `${cleanSlug}@upi`,
        invoicePrefix: cleanSlug.slice(0, 4).toUpperCase(),
      })
      .returning();

    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400000);
    await db.insert(saasSubscriptions).values({
      tenantId,
      planId: saasPlanId,
      status: "active",
      currentPeriodStart: now,
      currentPeriodEnd: nextMonth,
    });

    const outletId = `outlet-${tenantId}-1`;
    await db.insert(outlets).values({
      id: outletId,
      tenantId,
      name: `${name} Main Branch`,
      address: city || "Delhi NCR",
      phone: ownerPhone || "9876543210",
      active: true,
    });

    // Provision owner login account for new tenant
    const tempPasswordHash = await hashPassword("owner123");
    const emailToUse = (ownerEmail || `owner@${cleanSlug}.com`).toLowerCase();
    await db
      .insert(users)
      .values({
        tenantId,
        outletIds: [outletId],
        name: `${name} Owner`,
        email: emailToUse,
        phone: ownerPhone || "9876543210",
        passwordHash: tempPasswordHash,
        role: "owner",
        active: true,
      })
      .onConflictDoNothing();

    // Provision initial resource type + tables
    const typeId = `type-snooker-${tenantId}`;
    await db.insert(resourceTypes).values({
      id: typeId,
      tenantId,
      code: "snooker",
      name: "Snooker & Pool",
      icon: "CircleDot",
      color: "#8B5CF6",
      active: true,
    });

    const numTables = Math.min(20, Math.max(1, parseInt(tablesCount) || 4));
    for (let i = 1; i <= numTables; i++) {
      const resId = `res-${tenantId}-${i}`;
      const plainToken = `kiosk-${cleanSlug}-${i}`;
      await db.insert(resources).values({
        id: resId,
        tenantId,
        outletId,
        typeId,
        name: `Table ${i}`,
        status: "available",
        hourlyRatePaise: 30000,
        active: true,
      });
      await db.insert(devices).values({
        tenantId,
        resourceId: resId,
        tokenHash: hashDeviceToken(plainToken),
        deviceToken: plainToken,
        name: `Table ${i} Kiosk`,
        active: true,
      });
    }

    await db.insert(auditLog).values({
      tenantId: DEFAULT_TENANT_ID,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "onboard_tenant",
      entity: "tenant",
      entityId: createdTenant.id,
      reason: `Onboarded new gaming zone tenant '${name}' on ${planName || "Professional"}`,
    });

    return NextResponse.json({ success: true, tenant: createdTenant });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:tenants");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { tenantId, status } = body;

    if (!tenantId || !status) {
      return NextResponse.json({ error: "tenantId and status are required" }, { status: 400 });
    }

    const [updated] = await db
      .update(tenants)
      .set({ status, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    await db.insert(auditLog).values({
      tenantId: DEFAULT_TENANT_ID,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "update_tenant_status",
      entity: "tenant",
      entityId: updated.id,
      reason: `Tenant '${updated.name}' status changed to '${status}'`,
    });

    return NextResponse.json({ success: true, tenant: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
