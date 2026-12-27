import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  bookings,
  customers,
  invoices,
  memberships,
  resources,
  wallets,
} from "@/lib/db";
import { getScopedDb, resolvePublicTenantId } from "@/lib/db/scoped";
import { AVAILABLE_MEMBERSHIP_PLANS } from "@/lib/domain/pricing";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawPhone = searchParams.get("phone") || "";
    const rawVipCode = (searchParams.get("vipCode") || "").trim().toUpperCase();
    const tenantId = await resolvePublicTenantId({
      studio: searchParams.get("studio"),
      tenantId: searchParams.get("tenantId"),
    });

    const scoped = getScopedDb(tenantId);
    const [tenant, resourceList] = await Promise.all([
      scoped.getTenant(),
      scoped.getResources(),
    ]);
    const foodEnabled = Boolean(tenant?.foodEnabled);
    const foodMenu = foodEnabled ? await scoped.getFoodMenu(true) : [];

    const safeResources = resourceList.map((r) => ({
      id: r.id,
      name: r.name,
      typeCode: r.typeCode,
      status: r.status,
      hourlyRatePaise: r.hourlyRatePaise,
    }));

    let customerProfile: any = null;
    let activeMembership: any = null;
    let customerBookings: any[] = [];
    let customerInvoices: any[] = [];
    let customerFoodOrders: any[] = [];
    let walletBalancePaise = 0;

    if (rawVipCode) {
      const vipMem = await scoped.getMembershipByVipCode(rawVipCode);
      if (!vipMem) {
        return NextResponse.json(
          { error: `VIP Unique ID "${rawVipCode}" was not found.` },
          { status: 404 }
        );
      }

      activeMembership = {
        id: vipMem.id,
        vipCode: vipMem.vipCode,
        planId: vipMem.planId,
        name: vipMem.planName,
        includedMinutes: vipMem.includedMinutes,
        usedMinutes: vipMem.usedMinutes,
        remainingMinutes: vipMem.remainingMinutes,
        endsAt: vipMem.endsAt,
        status: vipMem.status,
        verifiedByVipId: true,
      };

      const [cust] = await db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.tenantId, tenantId),
            eq(customers.id, vipMem.customerId)
          )
        )
        .limit(1);

      if (cust) {
        customerProfile = cust;
      }
    } else if (rawPhone) {
      const normalizedPhone = rawPhone.replace(/\D/g, "").slice(-10);
      if (normalizedPhone.length === 10) {
        const [cust] = await db
          .select()
          .from(customers)
          .where(
            and(
              eq(customers.tenantId, tenantId),
              eq(customers.phone, normalizedPhone)
            )
          )
          .limit(1);

        if (cust) {
          customerProfile = cust;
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
            .orderBy(desc(memberships.createdAt))
            .limit(1);

          if (mem) {
            // Security: mask VIP Unique ID when browsing by phone number alone
            const code = mem.vipCode || "";
            const maskedCode =
              code.length > 4
                ? `${code.slice(0, 5)}****${code.slice(-4)}`
                : "****";
            activeMembership = {
              id: mem.id,
              vipCodeMasked: maskedCode,
              planId: mem.planId,
              name: mem.name,
              includedMinutes: mem.includedMinutes,
              usedMinutes: mem.usedMinutes,
              remainingMinutes: Math.max(0, mem.includedMinutes - mem.usedMinutes),
              endsAt: mem.endsAt.toISOString(),
              status: mem.status,
              verifiedByVipId: false,
            };
          }
        }
      }
    }

    if (customerProfile) {
      const [walletRow] = await db
        .select()
        .from(wallets)
        .where(
          and(
            eq(wallets.tenantId, tenantId),
            eq(wallets.customerId, customerProfile.id)
          )
        )
        .limit(1);
      walletBalancePaise = walletRow?.balancePaise || 0;

      const bRows = await db
        .select({
          id: bookings.id,
          bookingCode: bookings.bookingCode,
          resourceId: bookings.resourceId,
          resourceName: resources.name,
          slotStart: bookings.slotStart,
          durationMinutes: bookings.durationMinutes,
          advancePaise: bookings.advancePaise,
          totalEstimatePaise: bookings.totalEstimatePaise,
          paymentStatus: bookings.paymentStatus,
          status: bookings.status,
          createdAt: bookings.createdAt,
        })
        .from(bookings)
        .leftJoin(resources, eq(bookings.resourceId, resources.id))
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            eq(bookings.customerId, customerProfile.id)
          )
        )
        .orderBy(desc(bookings.createdAt))
        .limit(15);

      customerBookings = bRows.map((b) => ({
        ...b,
        resourceName: b.resourceName || "Table",
        slotStart: b.slotStart.toISOString(),
        createdAt: b.createdAt.toISOString(),
      }));

      const invRows = await db
        .select({
          id: invoices.id,
          invoiceNo: invoices.invoiceNo,
          totalPaise: invoices.totalPaise,
          status: invoices.status,
          issuedAt: invoices.issuedAt,
          paidAt: invoices.paidAt,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, tenantId),
            eq(invoices.customerId, customerProfile.id)
          )
        )
        .orderBy(desc(invoices.createdAt))
        .limit(10);

      customerInvoices = invRows.map((inv) => ({
        ...inv,
        issuedAt: inv.issuedAt.toISOString(),
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
      }));

      customerFoodOrders = await scoped.getFoodOrders({
        customerId: customerProfile.id,
        limit: 15,
      });
    }

    return NextResponse.json({
      tenant: {
        id: tenant?.id || tenantId,
        name: tenant?.name || "Gaming Studio",
        slug: tenant?.slug || "",
        logoUrl: tenant?.logoUrl || null,
        brandColor: tenant?.brandColor || "#8B5CF6",
        upiVpa: tenant?.upiVpa || "ps07gaming@upi",
        foodEnabled,
      },
      resources: safeResources,
      availablePlans: AVAILABLE_MEMBERSHIP_PLANS,
      foodEnabled,
      foodMenu,
      customer: customerProfile
        ? {
            id: customerProfile.id,
            name: customerProfile.name,
            phone: customerProfile.phone,
            visits: customerProfile.visits,
            totalSpentPaise: customerProfile.totalSpentPaise,
            walletBalancePaise,
          }
        : null,
      membership: activeMembership,
      bookings: customerBookings,
      invoices: customerInvoices,
      foodOrders: customerFoodOrders,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load customer portal" },
      { status: 500 }
    );
  }
}
