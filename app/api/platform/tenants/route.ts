import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { desc, eq } from "drizzle-orm";
import {
  db,
  auditLog,
  customers,
  devices,
  foodItems,
  invoices,
  memberships,
  outlets,
  payments,
  resources,
  resourceTypes,
  saasPlans,
  saasSubscriptions,
  sessions,
  tenants,
  users,
} from "@/lib/db";
import { hashPassword, encryptCredentialSecret, decryptCredentialSecret } from "@/lib/auth/jwt";
import { requireAuthSession, DEFAULT_TENANT_ID } from "@/lib/auth/session";
import { hashDeviceToken, getScopedDb } from "@/lib/db/scoped";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:tenants");
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(req.url);
    const inspectTenantId = searchParams.get("inspectTenantId");

    // Read-only isolated tenant inspector (does not mutate browser session cookie!)
    if (inspectTenantId) {
      const scoped = getScopedDb(inspectTenantId);
      const [
        tenant,
        tenantResources,
        recentAlerts,
        tenantPayments,
        tenantOutlets,
        tenantTypes,
        tenantUsers,
        tenantCustomers,
        tenantMemberships,
        tenantInvoices,
        tenantSessions,
      ] = await Promise.all([
        scoped.getTenant(),
        scoped.getResources(),
        scoped.getAlerts(false),
        db.select().from(payments).where(eq(payments.tenantId, inspectTenantId)),
        db.select().from(outlets).where(eq(outlets.tenantId, inspectTenantId)),
        db.select().from(resourceTypes).where(eq(resourceTypes.tenantId, inspectTenantId)),
        db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            phone: users.phone,
            role: users.role,
            active: users.active,
            provisionedPasswordEnc: users.provisionedPasswordEnc,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.tenantId, inspectTenantId)),
        db
          .select()
          .from(customers)
          .where(eq(customers.tenantId, inspectTenantId))
          .orderBy(desc(customers.totalSpentPaise)),
        db.select().from(memberships).where(eq(memberships.tenantId, inspectTenantId)),
        db.select().from(invoices).where(eq(invoices.tenantId, inspectTenantId)),
        db
          .select()
          .from(sessions)
          .where(eq(sessions.tenantId, inspectTenantId))
          .orderBy(desc(sessions.createdAt)),
      ]);

      if (!tenant) {
        return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
      }

      const now = new Date();
      const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const completedPayments = tenantPayments.filter((p) => p.status === "completed");
      const totalRevenuePaise = completedPayments.reduce((sum, p) => sum + p.amountPaise, 0);
      const todayRevenuePaise = completedPayments
        .filter((p) => p.createdAt.getTime() >= todayStartMs)
        .reduce((sum, p) => sum + p.amountPaise, 0);
      const cashRevenuePaise = completedPayments
        .filter((p) => p.method === "cash")
        .reduce((sum, p) => sum + p.amountPaise, 0);
      const upiRevenuePaise = completedPayments
        .filter((p) => p.method === "upi")
        .reduce((sum, p) => sum + p.amountPaise, 0);
      const otherRevenuePaise = Math.max(
        0,
        totalRevenuePaise - cashRevenuePaise - upiRevenuePaise
      );

      const resMap = new Map(tenantResources.map((r) => [r.id, r]));
      const custMap = new Map(tenantCustomers.map((c) => [c.id, c]));

      // Compute game category breakdown across tables & sessions
      const gameStatsMap = new Map<
        string,
        { code: string; name: string; tablesCount: number; sessionsCount: number; revenuePaise: number }
      >();
      for (const gt of tenantTypes) {
        gameStatsMap.set(gt.code, {
          code: gt.code,
          name: gt.name,
          tablesCount: 0,
          sessionsCount: 0,
          revenuePaise: 0,
        });
      }
      for (const r of tenantResources) {
        const entry = gameStatsMap.get(r.typeCode) || {
          code: r.typeCode,
          name: r.typeCode.replace("_", " ").toUpperCase(),
          tablesCount: 0,
          sessionsCount: 0,
          revenuePaise: 0,
        };
        entry.tablesCount += 1;
        gameStatsMap.set(r.typeCode, entry);
      }
      for (const s of tenantSessions) {
        const res = resMap.get(s.resourceId);
        const code = res?.typeCode || "other";
        const entry = gameStatsMap.get(code) || {
          code,
          name: code.replace("_", " ").toUpperCase(),
          tablesCount: 0,
          sessionsCount: 0,
          revenuePaise: 0,
        };
        entry.sessionsCount += 1;
        entry.revenuePaise += s.amountPaise || 0;
        gameStatsMap.set(code, entry);
      }

      const unpaidInvoices = tenantInvoices.filter((inv) => inv.status === "issued");
      const outstandingPaise = unpaidInvoices.reduce((sum, inv) => sum + inv.totalPaise, 0);

      return NextResponse.json({
        inspection: {
          tenant: {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            logoUrl: tenant.logoUrl || null,
            brandColor: tenant.brandColor || "#8B5CF6",
            status: tenant.status,
            upiVpa: tenant.upiVpa,
            gstin: tenant.gstin,
            gstRate: tenant.gstRate,
            invoicePrefix: tenant.invoicePrefix,
            foodEnabled: tenant.foodEnabled,
            kioskPin: tenant.kioskPin,
            kioskPairingVersion: tenant.kioskPairingVersion,
            createdAt: tenant.createdAt.toISOString(),
          },
          outlets: tenantOutlets.map((o) => ({
            id: o.id,
            name: o.name,
            address: o.address,
            phone: o.phone,
            active: o.active,
          })),
          resources: tenantResources,
          games: Array.from(gameStatsMap.values()),
          users: tenantUsers.map((u) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            phone: u.phone,
            role: u.role,
            active: u.active,
            password: decryptCredentialSecret(u.provisionedPasswordEnc),
            createdAt: u.createdAt.toISOString(),
          })),
          customers: tenantCustomers.slice(0, 30).map((c) => ({
            id: c.id,
            name: c.name,
            phone: c.phone,
            email: c.email,
            visits: c.visits,
            totalSpentPaise: c.totalSpentPaise,
          })),
          customersTotalCount: tenantCustomers.length,
          memberships: tenantMemberships.map((m) => ({
            id: m.id,
            vipCode: m.vipCode,
            name: m.name,
            status: m.status,
            remainingMinutes: Math.max(0, m.includedMinutes - m.usedMinutes),
            endsAt: m.endsAt.toISOString(),
          })),
          recentSessions: tenantSessions.slice(0, 15).map((s) => ({
            id: s.id,
            tableName: resMap.get(s.resourceId)?.name || "Station",
            customerName: custMap.get(s.customerId)?.name || "Guest",
            customerPhone: custMap.get(s.customerId)?.phone || "",
            status: s.status,
            startedBy: s.startedBy,
            amountPaise: s.amountPaise,
            startedAt: s.startedAt.toISOString(),
          })),
          alerts: recentAlerts.slice(0, 10),
          unresolvedAlertsCount: recentAlerts.length,
          totalRevenuePaise,
          todayRevenuePaise,
          cashRevenuePaise,
          upiRevenuePaise,
          otherRevenuePaise,
          totalInvoicesCount: tenantInvoices.length,
          unpaidInvoicesCount: unpaidInvoices.length,
          outstandingPaise,
          totalSessionsCount: tenantSessions.length,
          activeSessionsCount: tenantSessions.filter(
            (s) => s.status === "active" || s.status === "paused" || s.status === "stopping"
          ).length,
        },
      });
    }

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
        logoUrl: t.logoUrl || null,
        brandColor: t.brandColor || "#8B5CF6",
        status: t.status,
        foodEnabled: t.foodEnabled,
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
      logoUrl,
      brandColor,
      tablesCount,
      planName,
      monthlyFeeRupees,
      ownerEmail,
      ownerPhone,
      city,
      foodEnabled,
    } = body;

    if (!name || !slug) {
      return NextResponse.json({ error: "Tenant name and slug are required" }, { status: 400 });
    }

    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const tenantId = crypto.randomUUID();

    const feePaise = (Number(monthlyFeeRupees) || 4999) * 100;
    const saasPlanId =
      feePaise >= 800000
        ? "plan-saas-enterprise"
        : feePaise >= 400000
        ? "plan-saas-pro"
        : "plan-saas-starter";

    const kioskPin = String(crypto.randomInt(100000, 999999));

    const [createdTenant] = await db
      .insert(tenants)
      .values({
        id: tenantId,
        resellerId: "reseller-kgz-001",
        name,
        slug: cleanSlug,
        logoUrl: typeof logoUrl === "string" && logoUrl.trim() ? logoUrl.trim() : null,
        brandColor: typeof brandColor === "string" && brandColor.trim() ? brandColor.trim() : "#8B5CF6",
        status: "active",
        planId: saasPlanId,
        upiVpa: `${cleanSlug}@upi`,
        invoicePrefix: cleanSlug.slice(0, 4).toUpperCase(),
        foodEnabled: Boolean(foodEnabled),
        kioskPin,
        kioskPairingVersion: 1,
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

    const outletId = crypto.randomUUID();
    await db.insert(outlets).values({
      id: outletId,
      tenantId,
      name: `${name} Main Branch`,
      address: city || "Delhi NCR",
      phone: ownerPhone || "9876543210",
      active: true,
    });

    const makePass = () =>
      `Ps07#${crypto.randomBytes(2).toString("hex").toUpperCase()}${crypto.randomInt(1000, 9999)}`;

    const ownerEmailFinal = (ownerEmail || `owner@${cleanSlug}.com`).toLowerCase().trim();
    const roleSpecs = [
      { role: "owner", label: "Owner Console", email: ownerEmailFinal, panelUrl: "/owner" },
      { role: "manager", label: "Shift Manager", email: `manager@${cleanSlug}.com`, panelUrl: "/owner" },
      { role: "receptionist", label: "Reception Desk", email: `reception@${cleanSlug}.com`, panelUrl: "/reception" },
      { role: "kitchen", label: "Kitchen Display (KDS)", email: `kitchen@${cleanSlug}.com`, panelUrl: "/kitchen" },
    ] as const;

    const provisionedAccounts: Array<{
      role: string;
      label: string;
      email: string;
      password: string;
      panelUrl: string;
    }> = [];

    for (const spec of roleSpecs) {
      const plainPassword = makePass();
      const passwordHash = await hashPassword(plainPassword);
      await db
        .insert(users)
        .values({
          tenantId,
          outletIds: [outletId],
          name: `${name} ${spec.label}`,
          email: spec.email,
          phone: ownerPhone || "9876543210",
          passwordHash,
          provisionedPasswordEnc: encryptCredentialSecret(plainPassword),
          role: spec.role,
          active: true,
        })
        .onConflictDoNothing();

      provisionedAccounts.push({
        role: spec.role,
        label: spec.label,
        email: spec.email,
        password: plainPassword,
        panelUrl: spec.panelUrl,
      });
    }

    const typeId = crypto.randomUUID();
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
    const kioskUrls: Array<{ tableName: string; url: string }> = [];
    for (let i = 1; i <= numTables; i++) {
      const resId = crypto.randomUUID();
      const plainToken = `kiosk-${cleanSlug.slice(0, 12)}-${i}-${crypto.randomBytes(3).toString("hex")}`;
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
      kioskUrls.push({ tableName: `Table ${i}`, url: `/kiosk/${plainToken}` });
    }

    if (Boolean(foodEnabled)) {
      await db.insert(foodItems).values([
        {
          tenantId,
          name: "Classic Cold Coffee",
          category: "Beverages",
          pricePaise: 12000,
          gstRate: 5,
          isVeg: true,
          inStock: true,
          prepMinutes: 5,
          description: "House-brewed chilled iced coffee",
        },
        {
          tenantId,
          name: "Peri-Peri Loaded Fries",
          category: "Snacks",
          pricePaise: 16000,
          gstRate: 5,
          isVeg: true,
          inStock: true,
          prepMinutes: 8,
          description: "Crispy fries tossed in peri-peri spice + cheese dip",
        },
      ]);
    }

    await db.insert(auditLog).values({
      tenantId: DEFAULT_TENANT_ID,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "onboard_tenant",
      entity: "tenant",
      entityId: createdTenant.id,
      reason: `Onboarded new gaming zone tenant '${name}' on ${planName || "Professional"} with 4 staff panels + Kiosk PIN`,
    });

    return NextResponse.json({
      success: true,
      tenant: createdTenant,
      credentials: {
        studioName: createdTenant.name,
        slug: createdTenant.slug,
        kioskPin,
        loginUrl: "/login",
        accounts: provisionedAccounts,
        kioskUrls,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:tenants");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { tenantId, status, foodEnabled, logoUrl, brandColor } = body;

    if (
      !tenantId ||
      (status === undefined &&
        foodEnabled === undefined &&
        logoUrl === undefined &&
        brandColor === undefined)
    ) {
      return NextResponse.json(
        { error: "tenantId and at least one update field are required" },
        { status: 400 }
      );
    }

    const updateFields: Record<string, any> = { updatedAt: new Date() };
    if (status !== undefined) updateFields.status = status;
    if (typeof foodEnabled === "boolean") updateFields.foodEnabled = foodEnabled;
    if (logoUrl !== undefined) {
      updateFields.logoUrl = typeof logoUrl === "string" && logoUrl.trim() ? logoUrl.trim() : null;
    }
    if (typeof brandColor === "string" && brandColor.trim()) {
      updateFields.brandColor = brandColor.trim();
    }

    const [updated] = await db
      .update(tenants)
      .set(updateFields)
      .where(eq(tenants.id, tenantId))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    const changeParts: string[] = [];
    if (status !== undefined) changeParts.push(`status='${status}'`);
    if (typeof foodEnabled === "boolean") changeParts.push(`foodEnabled=${foodEnabled}`);
    if (logoUrl !== undefined) changeParts.push("logoUrl updated");
    if (brandColor !== undefined) changeParts.push(`brandColor='${updateFields.brandColor}'`);

    await db.insert(auditLog).values({
      tenantId: DEFAULT_TENANT_ID,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action:
        logoUrl !== undefined || brandColor !== undefined
          ? "update_tenant_branding"
          : typeof foodEnabled === "boolean" && status === undefined
          ? "toggle_tenant_food"
          : "update_tenant_status",
      entity: "tenant",
      entityId: updated.id,
      reason: `Tenant '${updated.name}' updated (${changeParts.join(", ")})`,
    });

    return NextResponse.json({ success: true, tenant: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
