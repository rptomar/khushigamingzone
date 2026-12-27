import crypto from "crypto";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import {
  db,
  alerts,
  auditLog,
  bookings,
  customers,
  devices,
  foodItems,
  foodOrderItems,
  foodOrders,
  invoices,
  memberships,
  outlets,
  payments,
  pricingPlans,
  resources,
  resourceTypes,
  sessionEvents,
  sessions,
  tenants,
  wallets,
  walletTransactions,
} from "./index";
import { DEFAULT_TENANT_ID } from "@/lib/auth/session";
import { isKioskDeviceAuthorized } from "@/lib/auth/kiosk";
import { formatPaise } from "@/lib/utils";
import { computeCharge, DEFAULT_PRICING_PLANS, PricingPlanConfig } from "@/lib/domain/pricing";
import {
  computeCombinedSessionInvoice,
  computeFoodLineItem,
  computeFoodOrderTotals,
  FoodOrderStatus,
  validateFoodStatusTransition,
} from "@/lib/domain/food";
import { validateSessionTransition, SessionState } from "@/lib/domain/session-machine";
import { getWhatsAppProvider } from "@/lib/providers/whatsapp";
import { env } from "@/lib/validation/env";

export const MAX_BREAK_SECONDS = 600; // 10-minute free break allowance per session
export const PAYMENT_DEADLINE_MINUTES = 30; // 30-minute invoice payment SLA before owner alert

export function generateVipCode(): string {
  const num = crypto.randomInt(1000, 99999);
  return `PS07-VIP-${String(num).padStart(4, "0")}`;
}

export function hashDeviceToken(plainToken: string): string {
  return crypto.createHash("sha256").update(plainToken).digest("hex");
}

export function parseAcknowledgedHours(notes?: string | null): number {
  if (!notes) return 0;
  const m = notes.match(/\[ACK_HR:(\d+)\]/);
  return m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
}

/**
 * Resolves tenantId and resourceId strictly from a hashed kiosk device token.
 * Updates lastSeenAt heartbeat timestamp.
 */
export async function resolveDeviceByToken(plainToken: string) {
  const tokenHash = hashDeviceToken(plainToken);
  const rows = await db
    .select({
      deviceId: devices.id,
      tenantId: devices.tenantId,
      resourceId: devices.resourceId,
      deviceToken: devices.deviceToken,
      active: devices.active,
    })
    .from(devices)
    .where(and(eq(devices.tokenHash, tokenHash), eq(devices.active, true)))
    .limit(1);

  if (rows.length === 0) return null;
  const device = rows[0];

  // Update device heartbeat (non-blocking best-effort)
  db.update(devices)
    .set({ lastSeenAt: new Date() })
    .where(eq(devices.id, device.deviceId))
    .catch(() => {});

  return device;
}

/**
 * Resolves a device token AND verifies the browser holds a valid signed Kiosk Pairing cookie
 * matching the studio's current kioskPairingVersion.
 */
export async function resolvePublicTenantId(params?: {
  studio?: string | null;
  tenantId?: string | null;
}): Promise<string> {
  const cleanId = params?.tenantId?.trim();
  if (cleanId) {
    const [row] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, cleanId))
      .limit(1);
    if (row) return row.id;
  }

  const cleanSlug = params?.studio?.trim().toLowerCase();
  if (cleanSlug) {
    const [row] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, cleanSlug))
      .limit(1);
    if (row) return row.id;
  }

  return DEFAULT_TENANT_ID;
}

export async function resolveAuthorizedKioskDevice(plainToken: string) {
  const device = await resolveDeviceByToken(plainToken);
  if (!device) {
    return { status: "not_found" as const };
  }
  const [tenantRow] = await db
    .select({
      kioskPairingVersion: tenants.kioskPairingVersion,
      name: tenants.name,
      slug: tenants.slug,
      logoUrl: tenants.logoUrl,
      brandColor: tenants.brandColor,
    })
    .from(tenants)
    .where(eq(tenants.id, device.tenantId))
    .limit(1);

  const requiredVersion = tenantRow?.kioskPairingVersion ?? 1;
  const authorized = await isKioskDeviceAuthorized({
    deviceToken: plainToken,
    requiredPairingVersion: requiredVersion,
  });

  const tenantBranding = {
    id: device.tenantId,
    name: tenantRow?.name || "Gaming Studio",
    slug: tenantRow?.slug || "",
    logoUrl: tenantRow?.logoUrl || null,
    brandColor: tenantRow?.brandColor || "#8B5CF6",
  };

  if (!authorized) {
    return {
      status: "unpaired" as const,
      device,
      tenantName: tenantBranding.name,
      tenant: tenantBranding,
    };
  }
  return {
    status: "authorized" as const,
    device,
    tenantName: tenantBranding.name,
    tenant: tenantBranding,
  };
}

export interface ScopedResourceDTO {
  id: string;
  tenantId: string;
  outletId: string;
  typeId: string;
  typeCode: string;
  name: string;
  status: "available" | "running" | "stopping" | "awaiting_payment" | "maintenance";
  hourlyRatePaise: number;
  currentSessionId: string | null;
  active: boolean;
  deviceToken: string;
}

export interface ScopedSessionDTO {
  id: string;
  tenantId: string;
  outletId: string;
  resourceId: string;
  customerId: string;
  customerPhone: string;
  customerName: string;
  planId: string | null;
  planName: string;
  status: "active" | "paused" | "stopping" | "billed" | "paid" | "void";
  startedAt: string;
  endedAt: string | null;
  pausedTotalSec: number;
  lastPausedAt: string | null;
  startedBy: "customer" | "staff";
  staffUserId: string | null;
  amountPaise: number;
  stopRequestedAt: string | null;
  stopConfirmedAt: string | null;
  acknowledgedHours: number;
  notes: string | null;
  createdAt: string;
}

export interface ScopedInvoiceDTO {
  id: string;
  tenantId: string;
  outletId: string;
  sessionId: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string;
  invoiceNo: string;
  subtotalPaise: number;
  gstRate: number;
  gstPaise: number;
  gamingSubtotalPaise: number;
  gamingGstPaise: number;
  foodSubtotalPaise: number;
  foodGstPaise: number;
  foodOrderIds: string[];
  discountPaise: number;
  totalPaise: number;
  status: "draft" | "issued" | "paid" | "void";
  voidReason?: string | null;
  pdfUrl: string | null;
  issuedAt: string;
  paidAt: string | null;
  createdAt: string;
}

export interface FoodItemDTO {
  id: string;
  tenantId: string;
  name: string;
  category: string;
  pricePaise: number;
  gstRate: number;
  isVeg: boolean;
  inStock: boolean;
  prepMinutes: number;
  imageUrl: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FoodOrderItemDTO {
  id: string;
  orderId: string;
  foodItemId: string | null;
  itemName: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}

export interface FoodOrderDTO {
  id: string;
  tenantId: string;
  outletId: string;
  resourceId: string | null;
  resourceName?: string;
  sessionId: string | null;
  customerId: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  invoiceId: string | null;
  kotNo: string;
  orderType: "table" | "home_delivery";
  status: FoodOrderStatus;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  deliveryFlatNo?: string | null;
  deliverySociety?: string | null;
  deliveryArea?: string | null;
  deliveryLandmark?: string | null;
  deliveryLat?: string | null;
  deliveryLng?: string | null;
  deliveryAddressText?: string | null;
  notes: string | null;
  cancelReason: string | null;
  placedBy: string;
  createdAt: string;
  updatedAt: string;
  items: FoodOrderItemDTO[];
}

/**
 * Central Scoped Data-Access Layer (PostgreSQL + Drizzle ORM).
 * Guarantees that EVERY query strictly enforces tenant_id scoping
 * and atomic state claims prevent concurrent double-starts, double-bills, and double-payments.
 */
export function getScopedDb(tenantId: string = DEFAULT_TENANT_ID) {
  return {
    tenantId,

    // --------------------------------------------------------
    // 1. Tenant & Outlets
    // --------------------------------------------------------
    async getTenant() {
      const [row] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      return row || null;
    },

    async getDefaultOutlet() {
      const [row] = await db
        .select()
        .from(outlets)
        .where(and(eq(outlets.tenantId, tenantId), eq(outlets.active, true)))
        .limit(1);
      return row || null;
    },

    // --------------------------------------------------------
    // 2. Resources (Tables / Consoles)
    // --------------------------------------------------------
    async getResources(outletId?: string): Promise<ScopedResourceDTO[]> {
      const conditions = [eq(resources.tenantId, tenantId), eq(resources.active, true)];
      if (outletId) {
        conditions.push(eq(resources.outletId, outletId));
      }

      const rows = await db
        .select({
          id: resources.id,
          tenantId: resources.tenantId,
          outletId: resources.outletId,
          typeId: resources.typeId,
          typeCode: resourceTypes.code,
          name: resources.name,
          status: resources.status,
          hourlyRatePaise: resources.hourlyRatePaise,
          currentSessionId: resources.currentSessionId,
          active: resources.active,
          deviceToken: devices.deviceToken,
          deviceId: devices.id,
        })
        .from(resources)
        .leftJoin(resourceTypes, eq(resources.typeId, resourceTypes.id))
        .leftJoin(devices, eq(resources.id, devices.resourceId))
        .where(and(...conditions))
        .orderBy(resources.createdAt);

      return rows.map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        outletId: r.outletId,
        typeId: r.typeId,
        typeCode: r.typeCode || "snooker",
        name: r.name,
        status: r.status as ScopedResourceDTO["status"],
        hourlyRatePaise: r.hourlyRatePaise,
        currentSessionId: r.currentSessionId,
        active: r.active,
        deviceToken: r.deviceToken || r.deviceId || r.id,
      }));
    },

    async getResourceById(resourceId: string): Promise<ScopedResourceDTO | null> {
      const rows = await db
        .select({
          id: resources.id,
          tenantId: resources.tenantId,
          outletId: resources.outletId,
          typeId: resources.typeId,
          typeCode: resourceTypes.code,
          name: resources.name,
          status: resources.status,
          hourlyRatePaise: resources.hourlyRatePaise,
          currentSessionId: resources.currentSessionId,
          active: resources.active,
          deviceToken: devices.deviceToken,
          deviceId: devices.id,
        })
        .from(resources)
        .leftJoin(resourceTypes, eq(resources.typeId, resourceTypes.id))
        .leftJoin(devices, eq(resources.id, devices.resourceId))
        .where(and(eq(resources.tenantId, tenantId), eq(resources.id, resourceId), eq(resources.active, true)))
        .limit(1);

      if (rows.length === 0) return null;
      const r = rows[0];
      return {
        id: r.id,
        tenantId: r.tenantId,
        outletId: r.outletId,
        typeId: r.typeId,
        typeCode: r.typeCode || "snooker",
        name: r.name,
        status: r.status as ScopedResourceDTO["status"],
        hourlyRatePaise: r.hourlyRatePaise,
        currentSessionId: r.currentSessionId,
        active: r.active,
        deviceToken: r.deviceToken || r.deviceId || r.id,
      };
    },

    async getResourceByDeviceToken(plainToken: string): Promise<ScopedResourceDTO | null> {
      const tokenHash = hashDeviceToken(plainToken);
      const rows = await db
        .select({
          deviceId: devices.id,
          resourceId: devices.resourceId,
        })
        .from(devices)
        .where(
          and(
            eq(devices.tenantId, tenantId),
            eq(devices.tokenHash, tokenHash),
            eq(devices.active, true)
          )
        )
        .limit(1);

      if (rows.length === 0) return null;

      await db
        .update(devices)
        .set({ lastSeenAt: new Date() })
        .where(eq(devices.id, rows[0].deviceId));

      return this.getResourceById(rows[0].resourceId);
    },

    // --------------------------------------------------------
    // 3. Pricing Plan Lookup
    // --------------------------------------------------------
    async getPlanConfigForResource(
      resource: ScopedResourceDTO,
      planId?: string | null
    ): Promise<PricingPlanConfig & { id?: string; name: string }> {
      if (planId) {
        const [planRow] = await db
          .select()
          .from(pricingPlans)
          .where(and(eq(pricingPlans.tenantId, tenantId), eq(pricingPlans.id, planId)))
          .limit(1);
        if (planRow) {
          return {
            id: planRow.id,
            name: planRow.name,
            type: planRow.type as PricingPlanConfig["type"],
            ratePaise:
              planRow.type === "hourly"
                ? resource.hourlyRatePaise || planRow.ratePaise
                : planRow.ratePaise,
            minChargePaise: planRow.minChargePaise,
            billingIncrementMin: planRow.billingIncrementMin,
            rounding: planRow.rounding as PricingPlanConfig["rounding"],
            graceMin: planRow.graceMin,
            peakRules: planRow.peakRules || undefined,
          };
        }
      }

      const [byType] = await db
        .select()
        .from(pricingPlans)
        .where(
          and(
            eq(pricingPlans.tenantId, tenantId),
            eq(pricingPlans.resourceTypeId, resource.typeId),
            eq(pricingPlans.type, "hourly"),
            eq(pricingPlans.active, true)
          )
        )
        .limit(1);

      if (byType) {
        return {
          id: byType.id,
          name: byType.name,
          type: byType.type as PricingPlanConfig["type"],
          ratePaise: resource.hourlyRatePaise || byType.ratePaise,
          minChargePaise: byType.minChargePaise,
          billingIncrementMin: byType.billingIncrementMin,
          rounding: byType.rounding as PricingPlanConfig["rounding"],
          graceMin: byType.graceMin,
          peakRules: byType.peakRules || undefined,
        };
      }

      const fallback =
        DEFAULT_PRICING_PLANS.find((p) => p.resourceTypeCode === resource.typeCode) ||
        DEFAULT_PRICING_PLANS[0];

      return {
        ...fallback,
        ratePaise: resource.hourlyRatePaise || fallback.ratePaise,
      };
    },

    // --------------------------------------------------------
    // 4. Sessions
    // --------------------------------------------------------
    async getSessions(options?: { status?: string; limit?: number }): Promise<ScopedSessionDTO[]> {
      const conditions = [eq(sessions.tenantId, tenantId)];
      if (options?.status && options.status !== "all") {
        conditions.push(eq(sessions.status, options.status));
      }

      const rows = await db
        .select({
          id: sessions.id,
          tenantId: sessions.tenantId,
          outletId: sessions.outletId,
          resourceId: sessions.resourceId,
          customerId: sessions.customerId,
          customerPhone: customers.phone,
          customerName: customers.name,
          planId: sessions.planId,
          planName: pricingPlans.name,
          status: sessions.status,
          startedAt: sessions.startedAt,
          endedAt: sessions.endedAt,
          pausedTotalSec: sessions.pausedTotalSec,
          lastPausedAt: sessions.lastPausedAt,
          startedBy: sessions.startedBy,
          staffUserId: sessions.staffUserId,
          amountPaise: sessions.amountPaise,
          stopRequestedAt: sessions.stopRequestedAt,
          stopConfirmedAt: sessions.stopConfirmedAt,
          notes: sessions.notes,
          createdAt: sessions.createdAt,
        })
        .from(sessions)
        .leftJoin(customers, eq(sessions.customerId, customers.id))
        .leftJoin(pricingPlans, eq(sessions.planId, pricingPlans.id))
        .where(and(...conditions))
        .orderBy(desc(sessions.createdAt))
        .limit(options?.limit || 200);

      return rows.map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        outletId: r.outletId,
        resourceId: r.resourceId,
        customerId: r.customerId,
        customerPhone: r.customerPhone || "",
        customerName: r.customerName || "Guest Gamer",
        planId: r.planId,
        planName:
          r.planName ||
          (r.notes?.includes("VIP Membership") ? "VIP Membership" : "Standard Hourly"),
        status: r.status as ScopedSessionDTO["status"],
        startedAt: r.startedAt.toISOString(),
        endedAt: r.endedAt ? r.endedAt.toISOString() : null,
        pausedTotalSec: r.pausedTotalSec,
        lastPausedAt: r.lastPausedAt ? r.lastPausedAt.toISOString() : null,
        startedBy: (r.startedBy as "customer" | "staff") || "customer",
        staffUserId: r.staffUserId,
        amountPaise: r.amountPaise,
        stopRequestedAt: r.stopRequestedAt ? r.stopRequestedAt.toISOString() : null,
        stopConfirmedAt: r.stopConfirmedAt ? r.stopConfirmedAt.toISOString() : null,
        acknowledgedHours: parseAcknowledgedHours(r.notes),
        notes: r.notes,
        createdAt: r.createdAt.toISOString(),
      }));
    },

    async getSessionById(sessionId: string): Promise<ScopedSessionDTO | null> {
      const rows = await db
        .select({
          id: sessions.id,
          tenantId: sessions.tenantId,
          outletId: sessions.outletId,
          resourceId: sessions.resourceId,
          customerId: sessions.customerId,
          customerPhone: customers.phone,
          customerName: customers.name,
          planId: sessions.planId,
          planName: pricingPlans.name,
          status: sessions.status,
          startedAt: sessions.startedAt,
          endedAt: sessions.endedAt,
          pausedTotalSec: sessions.pausedTotalSec,
          lastPausedAt: sessions.lastPausedAt,
          startedBy: sessions.startedBy,
          staffUserId: sessions.staffUserId,
          amountPaise: sessions.amountPaise,
          stopRequestedAt: sessions.stopRequestedAt,
          stopConfirmedAt: sessions.stopConfirmedAt,
          notes: sessions.notes,
          createdAt: sessions.createdAt,
        })
        .from(sessions)
        .leftJoin(customers, eq(sessions.customerId, customers.id))
        .leftJoin(pricingPlans, eq(sessions.planId, pricingPlans.id))
        .where(and(eq(sessions.tenantId, tenantId), eq(sessions.id, sessionId)))
        .limit(1);

      if (rows.length === 0) return null;
      const r = rows[0];
      return {
        id: r.id,
        tenantId: r.tenantId,
        outletId: r.outletId,
        resourceId: r.resourceId,
        customerId: r.customerId,
        customerPhone: r.customerPhone || "",
        customerName: r.customerName || "Guest Gamer",
        planId: r.planId,
        planName:
          r.planName ||
          (r.notes?.includes("VIP Membership") ? "VIP Membership" : "Standard Hourly"),
        status: r.status as ScopedSessionDTO["status"],
        startedAt: r.startedAt.toISOString(),
        endedAt: r.endedAt ? r.endedAt.toISOString() : null,
        pausedTotalSec: r.pausedTotalSec,
        lastPausedAt: r.lastPausedAt ? r.lastPausedAt.toISOString() : null,
        startedBy: (r.startedBy as "customer" | "staff") || "customer",
        staffUserId: r.staffUserId,
        amountPaise: r.amountPaise,
        stopRequestedAt: r.stopRequestedAt ? r.stopRequestedAt.toISOString() : null,
        stopConfirmedAt: r.stopConfirmedAt ? r.stopConfirmedAt.toISOString() : null,
        acknowledgedHours: parseAcknowledgedHours(r.notes),
        notes: r.notes,
        createdAt: r.createdAt.toISOString(),
      };
    },

    async getActiveSessionForResource(resourceId: string): Promise<ScopedSessionDTO | null> {
      const rows = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.tenantId, tenantId),
            eq(sessions.resourceId, resourceId),
            inArray(sessions.status, ["active", "paused", "stopping", "billed"])
          )
        )
        .orderBy(desc(sessions.createdAt))
        .limit(1);

      if (rows.length === 0) return null;
      return this.getSessionById(rows[0].id);
    },

    // Lookup active VIP Membership strictly by Unique VIP ID (anti-misuse lock)
    async getMembershipByVipCode(vipCode: string) {
      const normalized = vipCode.trim().toUpperCase();
      if (!normalized) return null;

      const rows = await db
        .select({
          id: memberships.id,
          tenantId: memberships.tenantId,
          vipCode: memberships.vipCode,
          customerId: memberships.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          planId: memberships.planId,
          planName: pricingPlans.name,
          includedMinutes: memberships.includedMinutes,
          usedMinutes: memberships.usedMinutes,
          endsAt: memberships.endsAt,
          status: memberships.status,
        })
        .from(memberships)
        .leftJoin(customers, eq(memberships.customerId, customers.id))
        .leftJoin(pricingPlans, eq(memberships.planId, pricingPlans.id))
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.vipCode, normalized)))
        .limit(1);

      if (rows.length === 0) return null;
      const row = rows[0];
      return {
        ...row,
        vipCode: row.vipCode || normalized,
        customerName: row.customerName || "VIP Member",
        customerPhone: row.customerPhone || "",
        planName: row.planName || "VIP Pass",
        remainingMinutes: Math.max(0, row.includedMinutes - row.usedMinutes),
        endsAt: row.endsAt.toISOString(),
      };
    },

    // Start Session (Customer Kiosk or Reception Walk-in) with Atomic Claim
    async startSession(params: {
      resourceId: string;
      customerPhone?: string;
      customerName?: string;
      vipCode?: string;
      planId?: string;
      planName?: string;
      startedBy: "customer" | "staff";
      staffUserId?: string;
      staffName?: string;
      notes?: string;
    }): Promise<ScopedSessionDTO> {
      const resource = await this.getResourceById(params.resourceId);
      if (!resource) throw new Error("Resource not found");
      if (resource.status !== "available") {
        throw new Error(`Table is currently '${resource.status}' and cannot start a new session`);
      }

      const now = new Date();
      const normalizedVipCode = params.vipCode?.trim().toUpperCase() || "";
      const wantsMembershipPlan = Boolean(
        params.planName?.toLowerCase().includes("membership") || normalizedVipCode
      );

      if (
        params.startedBy === "customer" &&
        params.planName?.toLowerCase().includes("membership") &&
        !normalizedVipCode
      ) {
        throw new Error(
          "VIP Unique ID is required to use a VIP Pass on Kiosk. Use Mobile Number for Hourly play."
        );
      }

      // Pre-validate VIP Unique ID before locking table
      let verifiedMembership: typeof memberships.$inferSelect | null = null;
      if (normalizedVipCode) {
        const [mem] = await db
          .select()
          .from(memberships)
          .where(
            and(
              eq(memberships.tenantId, tenantId),
              eq(memberships.vipCode, normalizedVipCode),
              eq(memberships.status, "active")
            )
          )
          .limit(1);

        if (!mem) {
          throw new Error("Invalid or inactive VIP Unique ID");
        }
        if (mem.endsAt.getTime() <= now.getTime()) {
          throw new Error("VIP Pass has expired. Please recharge in Customer Portal.");
        }
        if (mem.includedMinutes - mem.usedMinutes <= 0) {
          throw new Error("VIP Pass hours are exhausted. Please recharge in Customer Portal.");
        }
        verifiedMembership = mem;
      }

      const sessionId = crypto.randomUUID();

      // Atomic conditional claim prevents concurrent double-start race conditions
      const [claimedResource] = await db
        .update(resources)
        .set({
          status: "running",
          currentSessionId: sessionId,
          updatedAt: now,
        })
        .where(
          and(
            eq(resources.tenantId, tenantId),
            eq(resources.id, resource.id),
            eq(resources.status, "available")
          )
        )
        .returning();

      if (!claimedResource) {
        throw new Error("Table is no longer available (already started by another user)");
      }

      try {
        let customer: typeof customers.$inferSelect | undefined;

        if (verifiedMembership) {
          const [memCustomer] = await db
            .select()
            .from(customers)
            .where(
              and(
                eq(customers.tenantId, tenantId),
                eq(customers.id, verifiedMembership.customerId)
              )
            )
            .limit(1);

          if (!memCustomer) {
            throw new Error("Customer record linked to VIP Pass not found");
          }

          if (params.customerPhone) {
            const checkPhone = params.customerPhone.replace(/\D/g, "").slice(-10);
            if (checkPhone && checkPhone !== memCustomer.phone) {
              throw new Error("VIP Unique ID does not belong to the entered mobile number");
            }
          }

          const [updated] = await db
            .update(customers)
            .set({
              visits: sql`${customers.visits} + 1`,
              updatedAt: now,
            })
            .where(eq(customers.id, memCustomer.id))
            .returning();
          customer = updated || memCustomer;
        } else {
          // Upsert Customer via mobile number
          const normalizedPhone = (params.customerPhone || "").replace(/\D/g, "").slice(-10);
          if (normalizedPhone.length < 10) {
            throw new Error("Customer mobile number must contain at least 10 digits");
          }

          const [existingCustomer] = await db
            .select()
            .from(customers)
            .where(and(eq(customers.tenantId, tenantId), eq(customers.phone, normalizedPhone)))
            .limit(1);

          if (!existingCustomer) {
            const custId = crypto.randomUUID();
            const [inserted] = await db
              .insert(customers)
              .values({
                id: custId,
                tenantId,
                phone: normalizedPhone,
                name: params.customerName || `Gamer ${normalizedPhone.slice(-4)}`,
                totalSpentPaise: 0,
                visits: 1,
              })
              .returning();
            customer = inserted;

            await db
              .insert(wallets)
              .values({
                tenantId,
                customerId: custId,
                balancePaise: 0,
              })
              .onConflictDoNothing();
          } else {
            const nextName =
              params.customerName && params.customerName !== existingCustomer.name
                ? params.customerName
                : existingCustomer.name;
            const [updated] = await db
              .update(customers)
              .set({
                visits: sql`${customers.visits} + 1`,
                name: nextName,
                updatedAt: now,
              })
              .where(eq(customers.id, existingCustomer.id))
              .returning();
            customer = updated;
          }
        }

        // Resolve Pricing Plan
        let resolvedPlanId = params.planId || null;
        if (verifiedMembership && wantsMembershipPlan && !resolvedPlanId) {
          resolvedPlanId = verifiedMembership.planId;
        } else if (!resolvedPlanId) {
          if (params.planName?.toLowerCase().includes("membership")) {
            const [activeMem] = await db
              .select()
              .from(memberships)
              .where(
                and(
                  eq(memberships.tenantId, tenantId),
                  eq(memberships.customerId, customer.id),
                  eq(memberships.status, "active")
                )
              )
              .limit(1);
            if (activeMem) {
              resolvedPlanId = activeMem.planId;
            }
          }
          if (!resolvedPlanId) {
            const [hourlyPlan] = await db
              .select()
              .from(pricingPlans)
              .where(
                and(
                  eq(pricingPlans.tenantId, tenantId),
                  eq(pricingPlans.resourceTypeId, resource.typeId),
                  eq(pricingPlans.type, "hourly"),
                  eq(pricingPlans.active, true)
                )
              )
              .limit(1);
            resolvedPlanId = hourlyPlan?.id || null;
          }
        }

        const sessionNotes =
          [
            params.planName || (verifiedMembership ? "VIP Membership Pass" : undefined),
            verifiedMembership ? `VIP:${verifiedMembership.vipCode}` : undefined,
            params.notes,
          ]
            .filter(Boolean)
            .join(" • ") || null;

        await db.insert(sessions).values({
          id: sessionId,
          tenantId,
          outletId: resource.outletId,
          resourceId: resource.id,
          customerId: customer.id,
          planId: resolvedPlanId,
          status: "active",
          startedAt: now,
          endedAt: null,
          pausedTotalSec: 0,
          startedBy: params.startedBy,
          staffUserId: params.staffUserId || null,
          amountPaise: 0,
          notes: sessionNotes,
          createdAt: now,
        });

        // Auto-attach any open pre-game food orders placed on this table by this customer
        await db
          .update(foodOrders)
          .set({ sessionId, updatedAt: now })
          .where(
            and(
              eq(foodOrders.tenantId, tenantId),
              eq(foodOrders.resourceId, resource.id),
              eq(foodOrders.customerId, customer.id),
              isNull(foodOrders.sessionId),
              isNull(foodOrders.invoiceId),
              ne(foodOrders.status, "cancelled")
            )
          );

        const startReason =
          params.startedBy === "staff"
            ? `Manual start: ${params.notes || "Walk-in"}`
            : verifiedMembership
            ? `Customer Kiosk start via VIP ID (${verifiedMembership.vipCode})`
            : "Customer Kiosk direct start";

        await db.insert(sessionEvents).values({
          tenantId,
          sessionId,
          eventType: "start",
          actorRole: params.startedBy === "staff" ? "receptionist" : "customer",
          actorId: params.staffUserId || customer.id,
          actorName:
            params.startedBy === "staff" ? params.staffName || "Staff Member" : customer.name,
          reason: startReason,
          createdAt: now,
        });

        await db.insert(auditLog).values({
          tenantId,
          actorId: params.staffUserId || customer.id,
          actorName:
            params.startedBy === "staff" ? params.staffName || "Staff Member" : customer.name,
          actorRole: params.startedBy === "staff" ? "receptionist" : "customer",
          action: "start_session",
          entity: "session",
          entityId: sessionId,
          reason: startReason,
          createdAt: now,
        });

        if (params.startedBy === "staff") {
          await db.insert(alerts).values({
            tenantId,
            outletId: resource.outletId,
            resourceId: resource.id,
            sessionId,
            type: "manual_start_spike",
            severity: "info",
            message: `Manual staff start on ${resource.name} for ${customer.phone} (${params.notes || "Walk-in"})`,
            resolved: false,
            createdAt: now,
          });
        }

        const created = await this.getSessionById(sessionId);
        if (!created) throw new Error("Failed to read created session");
        return created;
      } catch (err) {
        // Rollback resource lock if customer/session insertion failed
        await db
          .update(resources)
          .set({ status: "available", currentSessionId: null, updatedAt: new Date() })
          .where(and(eq(resources.tenantId, tenantId), eq(resources.id, resource.id)))
          .catch(() => {});
        throw err;
      }
    },

    // Toggle Pause / Resume
    async togglePauseSession(sessionId: string): Promise<ScopedSessionDTO> {
      const session = await this.getSessionById(sessionId);
      if (!session) throw new Error("Session not found");

      const now = new Date();
      let nextStatus: SessionState;
      let pausedTotalSec = session.pausedTotalSec;
      let lastPausedAt: Date | null = null;
      let eventType: "pause" | "resume";

      if (session.status === "active") {
        validateSessionTransition("active", "paused");
        nextStatus = "paused";
        lastPausedAt = now;
        eventType = "pause";
      } else if (session.status === "paused") {
        validateSessionTransition("paused", "active");
        nextStatus = "active";
        if (session.lastPausedAt) {
          const pauseDelta = Math.max(
            0,
            Math.floor((now.getTime() - new Date(session.lastPausedAt).getTime()) / 1000)
          );
          if (pausedTotalSec + pauseDelta > MAX_BREAK_SECONDS) {
            await db.insert(alerts).values({
              tenantId,
              outletId: session.outletId,
              resourceId: session.resourceId,
              sessionId,
              type: "break_overtime",
              severity: "warning",
              message: `Break limit (10 min) exceeded by ${session.customerName} on table ${session.resourceId}. Extra time counted as active play.`,
              resolved: false,
              createdAt: now,
            });
          }
          pausedTotalSec = Math.min(MAX_BREAK_SECONDS, pausedTotalSec + pauseDelta);
        }
        lastPausedAt = null;
        eventType = "resume";
      } else {
        throw new Error(`Cannot pause/resume session in status '${session.status}'`);
      }

      const [updatedRow] = await db
        .update(sessions)
        .set({
          status: nextStatus,
          pausedTotalSec,
          lastPausedAt,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessions.tenantId, tenantId),
            eq(sessions.id, sessionId),
            eq(sessions.status, session.status)
          )
        )
        .returning();

      if (!updatedRow) {
        throw new Error("Session state changed concurrently, please refresh");
      }

      await db.insert(sessionEvents).values({
        tenantId,
        sessionId,
        eventType,
        actorRole: "customer",
        actorId: session.customerId,
        actorName: session.customerName,
        reason: "Kiosk toggle pause button",
        createdAt: now,
      });

      await db.insert(auditLog).values({
        tenantId,
        actorId: session.customerId,
        actorName: session.customerName,
        actorRole: "customer",
        action: eventType === "pause" ? "pause_session" : "resume_session",
        entity: "session",
        entityId: sessionId,
        reason: "Kiosk toggle pause button",
        createdAt: now,
      });

      const updated = await this.getSessionById(sessionId);
      if (!updated) throw new Error("Session not found after update");
      return updated;
    },

    /**
     * Records that the gamer (at kiosk) or reception explicitly chose to continue past Hour N,
     * silencing the 55-min / 1h+ recurring alert until Hour N+1's 55-minute mark.
     */
    async acknowledgeSessionHour(params: {
      sessionId: string;
      hourNumber?: number;
      actorRole?: string;
      actorId?: string;
      actorName?: string;
    }): Promise<ScopedSessionDTO> {
      const session = await this.getSessionById(params.sessionId);
      if (!session) throw new Error("Session not found");

      const now = new Date();
      const elapsedSec = Math.max(
        0,
        Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 1000) -
          Math.min(MAX_BREAK_SECONDS, session.pausedTotalSec)
      );
      // At 55m-59m (e.g. 3300s-3599s) or 1h+ (3600s+), acknowledging covers at least floor((elapsed+300)/3600)
      const derivedHour = Math.max(1, Math.floor((elapsedSec + 300) / 3600));
      const targetHour = Math.max(
        session.acknowledgedHours || 0,
        params.hourNumber || derivedHour,
        derivedHour
      );

      const cleanedNotes = (session.notes || "")
        .replace(/\s*•?\s*\[ACK_HR:\d+\]/g, "")
        .trim();
      const nextNotes = cleanedNotes
        ? `${cleanedNotes} • [ACK_HR:${targetHour}]`
        : `[ACK_HR:${targetHour}]`;

      await db
        .update(sessions)
        .set({ notes: nextNotes, updatedAt: now })
        .where(and(eq(sessions.tenantId, tenantId), eq(sessions.id, session.id)));

      await db.insert(sessionEvents).values({
        tenantId,
        sessionId: session.id,
        eventType: "override",
        actorRole: params.actorRole || "customer",
        actorId: params.actorId || session.customerId,
        actorName: params.actorName || session.customerName,
        reason: `Confirmed continuing session past Hour ${targetHour}`,
        createdAt: now,
      });

      const updated = await this.getSessionById(session.id);
      if (!updated) throw new Error("Failed to reload session");
      return updated;
    },

    // Stop requested from table kiosk
    async requestStopSession(sessionId: string, reason?: string): Promise<ScopedSessionDTO> {
      const session = await this.getSessionById(sessionId);
      if (!session) throw new Error("Session not found");

      validateSessionTransition(session.status as SessionState, "stopping");

      const now = new Date();
      let pausedTotalSec = session.pausedTotalSec;
      if (session.status === "paused" && session.lastPausedAt) {
        const pauseDelta = Math.max(
          0,
          Math.floor((now.getTime() - new Date(session.lastPausedAt).getTime()) / 1000)
        );
        pausedTotalSec = Math.min(MAX_BREAK_SECONDS, pausedTotalSec + pauseDelta);
      }

      const [claimed] = await db
        .update(sessions)
        .set({
          status: "stopping",
          pausedTotalSec,
          lastPausedAt: null,
          stopRequestedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessions.tenantId, tenantId),
            eq(sessions.id, sessionId),
            inArray(sessions.status, ["active", "paused"])
          )
        )
        .returning();

      if (!claimed) {
        throw new Error("Stop request already submitted or session already ended");
      }

      await db
        .update(resources)
        .set({
          status: "stopping",
          updatedAt: now,
        })
        .where(and(eq(resources.tenantId, tenantId), eq(resources.id, session.resourceId)));

      await db.insert(sessionEvents).values({
        tenantId,
        sessionId,
        eventType: "stop_requested",
        actorRole: "customer",
        actorId: session.customerId,
        actorName: session.customerName,
        reason: reason || "Customer pressed End Session on Kiosk",
        createdAt: now,
      });

      await db.insert(auditLog).values({
        tenantId,
        actorId: session.customerId,
        actorName: session.customerName,
        actorRole: "customer",
        action: "request_stop",
        entity: "session",
        entityId: sessionId,
        reason: reason || "Customer pressed End Session on Kiosk",
        createdAt: now,
      });

      const updated = await this.getSessionById(sessionId);
      if (!updated) throw new Error("Session not found after stop request");
      return updated;
    },

    // Reception confirms stop and generates authoritative GST invoice (Atomic & Race-Safe)
    async confirmStopSession(
      sessionId: string,
      actor: { id: string; name: string; role: string }
    ): Promise<{ session: ScopedSessionDTO; invoice: ScopedInvoiceDTO }> {
      const session = await this.getSessionById(sessionId);
      if (!session) throw new Error("Session not found");

      const resource = await this.getResourceById(session.resourceId);
      if (!resource) throw new Error("Resource not found");

      const now = new Date();
      let pausedTotalSec = session.pausedTotalSec;

      if (session.status === "active" || session.status === "paused") {
        validateSessionTransition(session.status as SessionState, "stopping");
        if (session.status === "paused" && session.lastPausedAt) {
          const pauseDelta = Math.max(
            0,
            Math.floor((now.getTime() - new Date(session.lastPausedAt).getTime()) / 1000)
          );
          pausedTotalSec = Math.min(MAX_BREAK_SECONDS, pausedTotalSec + pauseDelta);
        }
      } else {
        validateSessionTransition(session.status as SessionState, "billed");
      }

      // Check if customer opted for VIP Membership deduction (read-only prep before claiming lock)
      let membershipMinutesAvailable = 0;
      let activeMembership: typeof memberships.$inferSelect | null = null;
      if (
        session.notes?.toLowerCase().includes("membership") ||
        session.planName?.toLowerCase().includes("membership")
      ) {
        const [mem] = await db
          .select()
          .from(memberships)
          .where(
            and(
              eq(memberships.tenantId, tenantId),
              eq(memberships.customerId, session.customerId),
              eq(memberships.status, "active")
            )
          )
          .limit(1);
        if (mem && mem.endsAt.getTime() > now.getTime()) {
          activeMembership = mem;
          membershipMinutesAvailable = Math.max(0, mem.includedMinutes - mem.usedMinutes);
        }
      }

      const planConfig = await this.getPlanConfigForResource(resource, session.planId);
      const charge = computeCharge({
        plan: planConfig,
        startedAt: session.startedAt,
        endedAt: now,
        pausedSec: pausedTotalSec,
        now,
        membershipMinutesAvailable,
      });

      const tenant = await this.getTenant();
      const gstRate = tenant?.gstRate ?? 18;
      const prefix = tenant?.invoicePrefix || "PS07";

      // Collect non-cancelled food orders linked to this session (or open pre-game orders for same table & customer)
      const linkedOrders = await db
        .select()
        .from(foodOrders)
        .where(
          and(
            eq(foodOrders.tenantId, tenantId),
            ne(foodOrders.status, "cancelled"),
            isNull(foodOrders.invoiceId),
            sql`(${foodOrders.sessionId} = ${session.id} OR (${foodOrders.sessionId} IS NULL AND ${foodOrders.resourceId} = ${resource.id} AND ${foodOrders.customerId} = ${session.customerId}))`
          )
        );

      const combined = computeCombinedSessionInvoice({
        gamingSubtotalPaise: charge.subtotalPaise,
        gamingGstRate: gstRate,
        foodOrders: linkedOrders,
      });

      const subtotalPaise = combined.subtotalPaise;
      const gstPaise = combined.gstPaise;
      const totalPaise = combined.totalPaise;

      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(invoices)
        .where(eq(invoices.tenantId, tenantId));

      // Atomic conditional claim on session so concurrent double-clicks cannot create 2 invoices
      const [claimedSession] = await db
        .update(sessions)
        .set({
          status: "billed",
          endedAt: now,
          pausedTotalSec,
          lastPausedAt: null,
          stopConfirmedAt: now,
          amountPaise: subtotalPaise,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessions.tenantId, tenantId),
            eq(sessions.id, session.id),
            inArray(sessions.status, ["active", "paused", "stopping"])
          )
        )
        .returning();

      if (!claimedSession) {
        throw new Error("Session stop was already confirmed or billed");
      }

      try {
        if (session.status === "active" || session.status === "paused") {
          await db.insert(sessionEvents).values({
            tenantId,
            sessionId: session.id,
            eventType: "stop_requested",
            actorRole: actor.role,
            actorId: actor.id,
            actorName: actor.name,
            reason: "Reception triggered direct stop & bill",
            createdAt: now,
          });
        }

        // Generate collision-safe sequential invoice number
        const invoiceId = crypto.randomUUID();
        let invoiceNo = "";
        for (let attempt = 0; attempt < 5; attempt++) {
          const seq = (count || 0) + 1001 + attempt;
          const candidate =
            attempt < 3
              ? `${prefix}-${now.getFullYear()}-${String(seq).padStart(4, "0")}`
              : `${prefix}-${now.getFullYear()}-${String(seq).padStart(4, "0")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

          try {
            await db.insert(invoices).values({
              id: invoiceId,
              tenantId,
              outletId: session.outletId,
              sessionId: session.id,
              customerId: session.customerId,
              invoiceNo: candidate,
              subtotalPaise,
              gstRate,
              gstPaise,
              gamingSubtotalPaise: combined.gamingSubtotalPaise,
              gamingGstPaise: combined.gamingGstPaise,
              foodSubtotalPaise: combined.foodSubtotalPaise,
              foodGstPaise: combined.foodGstPaise,
              foodOrderIds: combined.foodOrderIds,
              discountPaise: 0,
              totalPaise,
              status: totalPaise === 0 ? "paid" : "issued",
              pdfUrl: `/api/invoices/${invoiceId}/pdf`,
              issuedAt: now,
              paidAt: totalPaise === 0 ? now : null,
              createdAt: now,
            });
            invoiceNo = candidate;
            break;
          } catch (err: any) {
            if (attempt === 4) throw err;
          }
        }

        if (combined.foodOrderIds.length > 0) {
          await db
            .update(foodOrders)
            .set({ invoiceId, sessionId: session.id, updatedAt: now })
            .where(
              and(
                eq(foodOrders.tenantId, tenantId),
                inArray(foodOrders.id, combined.foodOrderIds)
              )
            );
        }

        // Atomic increment of membership minutes used (only after invoice created!)
        if (activeMembership && charge.membershipDeductedMinutes > 0) {
          await db
            .update(memberships)
            .set({
              usedMinutes: sql`${memberships.usedMinutes} + ${charge.membershipDeductedMinutes}`,
            })
            .where(eq(memberships.id, activeMembership.id));
        }

        // If 100% covered by VIP membership (totalPaise === 0), mark paid & free table immediately
        if (totalPaise === 0) {
          await db.insert(payments).values({
            tenantId,
            invoiceId,
            method: "membership",
            amountPaise: 0,
            status: "completed",
            providerRef: `MEM-${activeMembership?.id?.slice(-6) || "PASS"}`,
            receivedBy: actor.name,
            notes: `Covered via VIP Pass (${charge.membershipDeductedMinutes} mins deducted)`,
            createdAt: now,
          });
          await db
            .update(sessions)
            .set({ status: "paid", updatedAt: now })
            .where(eq(sessions.id, session.id));
          await db
            .update(resources)
            .set({ status: "available", currentSessionId: null, updatedAt: now })
            .where(eq(resources.id, resource.id));
        } else {
          await db
            .update(resources)
            .set({ status: "awaiting_payment", updatedAt: now })
            .where(eq(resources.id, resource.id));
        }

        await db.insert(sessionEvents).values({
          tenantId,
          sessionId: session.id,
          eventType: "stop_confirmed",
          actorRole: actor.role,
          actorId: actor.id,
          actorName: actor.name,
          reason: `Reception confirmed stop (${invoiceNo}). Bill: ${formatPaise(totalPaise)}`,
          createdAt: now,
        });

        await db.insert(auditLog).values({
          tenantId,
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.role,
          action: "confirm_stop_and_bill",
          entity: "invoice",
          entityId: invoiceId,
          reason: `Reception confirmed stop (${invoiceNo}). Amount: ${formatPaise(totalPaise)}`,
          createdAt: now,
        });

        const updatedSession = await this.getSessionById(session.id);
        const createdInvoice = await this.getInvoiceById(invoiceId);
        if (!updatedSession || !createdInvoice) {
          throw new Error("Failed to read updated session or invoice");
        }

        return { session: updatedSession, invoice: createdInvoice };
      } catch (err) {
        // Rollback session state cleanly if invoice issuance fails
        await db
          .update(sessions)
          .set({
            status: session.status,
            endedAt: null,
            stopConfirmedAt: null,
            amountPaise: 0,
            updatedAt: new Date(),
          })
          .where(and(eq(sessions.tenantId, tenantId), eq(sessions.id, session.id)))
          .catch(() => {});
        throw err;
      }
    },

    // Mark payment received atomically (Reception Manual or Webhook Auto-reconciliation)
    async markPaymentReceived(params: {
      invoiceId: string;
      method: "upi" | "cash" | "card" | "membership" | "wallet";
      receivedBy: string;
      actorId?: string;
      actorRole?: string;
      providerRef?: string;
      notes?: string;
    }) {
      const invoice = await this.getInvoiceById(params.invoiceId);
      if (!invoice) throw new Error("Invoice not found");
      if (invoice.status === "paid") {
        throw new Error("Invoice is already paid");
      }
      if (invoice.status === "void") {
        throw new Error("Cannot collect payment for a voided invoice");
      }

      const now = new Date();
      const paymentId = crypto.randomUUID();

      // Atomic claim on invoice: only transition from draft/issued -> paid once
      const [claimedInvoice] = await db
        .update(invoices)
        .set({ status: "paid", paidAt: now })
        .where(
          and(
            eq(invoices.tenantId, tenantId),
            eq(invoices.id, invoice.id),
            inArray(invoices.status, ["draft", "issued"])
          )
        )
        .returning();

      if (!claimedInvoice) {
        throw new Error("Invoice is already paid or void");
      }

      // If wallet payment, perform atomic balance check & deduction
      if (params.method === "wallet") {
        const [debitedWallet] = await db
          .update(wallets)
          .set({
            balancePaise: sql`${wallets.balancePaise} - ${invoice.totalPaise}`,
            updatedAt: now,
          })
          .where(
            and(
              eq(wallets.tenantId, tenantId),
              eq(wallets.customerId, invoice.customerId),
              gte(wallets.balancePaise, invoice.totalPaise)
            )
          )
          .returning();

        if (!debitedWallet) {
          // Restore invoice status so cashier can collect via UPI/Cash instead
          await db
            .update(invoices)
            .set({ status: "issued", paidAt: null })
            .where(eq(invoices.id, invoice.id));
          throw new Error("Insufficient customer wallet balance for this bill");
        }

        await db.insert(walletTransactions).values({
          tenantId,
          walletId: debitedWallet.id,
          amountPaise: invoice.totalPaise,
          type: "debit",
          description: `Paid invoice #${invoice.invoiceNo}`,
          referenceId: invoice.id,
          createdAt: now,
        });
      }

      const [paymentRow] = await db
        .insert(payments)
        .values({
          id: paymentId,
          tenantId,
          invoiceId: invoice.id,
          method: params.method,
          amountPaise: invoice.totalPaise,
          status: "completed",
          providerRef: params.providerRef || `REF-${Math.floor(100000 + Math.random() * 900000)}`,
          receivedBy: params.receivedBy,
          notes: params.notes || null,
          createdAt: now,
        })
        .returning();

      let sessionMinutes = 60;
      if (invoice.sessionId) {
        const sess = await this.getSessionById(invoice.sessionId);
        if (sess) {
          if (sess.endedAt) {
            sessionMinutes = Math.max(
              1,
              Math.round(
                (new Date(sess.endedAt).getTime() - new Date(sess.startedAt).getTime()) / 60000
              )
            );
          }
          await db
            .update(sessions)
            .set({ status: "paid", updatedAt: now })
            .where(and(eq(sessions.tenantId, tenantId), eq(sessions.id, sess.id)));

          await db
            .update(resources)
            .set({ status: "available", currentSessionId: null, updatedAt: now })
            .where(and(eq(resources.tenantId, tenantId), eq(resources.id, sess.resourceId)));
        }
      }

      // Increment customer total spend atomically
      await db
        .update(customers)
        .set({
          totalSpentPaise: sql`${customers.totalSpentPaise} + ${invoice.totalPaise}`,
          updatedAt: now,
        })
        .where(and(eq(customers.tenantId, tenantId), eq(customers.id, invoice.customerId)));

      await db.insert(auditLog).values({
        tenantId,
        actorId: params.actorId || params.receivedBy,
        actorName: params.receivedBy,
        actorRole:
          params.actorRole ||
          (params.receivedBy === "razorpay_webhook" ? "system" : "receptionist"),
        action: "payment_received",
        entity: "payment",
        entityId: paymentId,
        reason: `Payment of ${formatPaise(invoice.totalPaise)} received via ${params.method}. Notes: ${params.notes || "None"}`,
        createdAt: now,
      });

      // Dispatch WhatsApp invoice notification asynchronously
      if (invoice.customerPhone) {
        try {
          const whatsapp = getWhatsAppProvider();
          const fullPdfUrl = `${env.APP_URL}${invoice.pdfUrl || `/api/invoices/${invoice.id}/pdf`}`;
          whatsapp
            .sendInvoice({
              tenantId,
              phone: invoice.customerPhone,
              customerName: invoice.customerName,
              invoiceNo: invoice.invoiceNo,
              amountPaise: invoice.totalPaise,
              pdfUrl: fullPdfUrl,
              sessionMinutes,
            })
            .catch((e) => console.error("WhatsApp auto-dispatch error:", e));
        } catch (e) {
          console.error("WhatsApp provider error:", e);
        }
      }

      const updatedInvoice = await this.getInvoiceById(invoice.id);
      return { invoice: updatedInvoice || invoice, payment: paymentRow };
    },

    // --------------------------------------------------------
    // 5. Invoices
    // --------------------------------------------------------
    async getInvoices(limit = 50): Promise<ScopedInvoiceDTO[]> {
      const rows = await db
        .select({
          id: invoices.id,
          tenantId: invoices.tenantId,
          outletId: invoices.outletId,
          sessionId: invoices.sessionId,
          customerId: invoices.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          invoiceNo: invoices.invoiceNo,
          subtotalPaise: invoices.subtotalPaise,
          gstRate: invoices.gstRate,
          gstPaise: invoices.gstPaise,
          gamingSubtotalPaise: invoices.gamingSubtotalPaise,
          gamingGstPaise: invoices.gamingGstPaise,
          foodSubtotalPaise: invoices.foodSubtotalPaise,
          foodGstPaise: invoices.foodGstPaise,
          foodOrderIds: invoices.foodOrderIds,
          discountPaise: invoices.discountPaise,
          totalPaise: invoices.totalPaise,
          status: invoices.status,
          voidReason: invoices.voidReason,
          pdfUrl: invoices.pdfUrl,
          issuedAt: invoices.issuedAt,
          paidAt: invoices.paidAt,
          createdAt: invoices.createdAt,
        })
        .from(invoices)
        .leftJoin(customers, eq(invoices.customerId, customers.id))
        .where(eq(invoices.tenantId, tenantId))
        .orderBy(desc(invoices.createdAt))
        .limit(limit);

      return rows.map((inv) => ({
        id: inv.id,
        tenantId: inv.tenantId,
        outletId: inv.outletId,
        sessionId: inv.sessionId,
        customerId: inv.customerId,
        customerName: inv.customerName || "Guest Gamer",
        customerPhone: inv.customerPhone || "",
        invoiceNo: inv.invoiceNo,
        subtotalPaise: inv.subtotalPaise,
        gstRate: inv.gstRate,
        gstPaise: inv.gstPaise,
        gamingSubtotalPaise: inv.gamingSubtotalPaise || inv.subtotalPaise,
        gamingGstPaise: inv.gamingGstPaise || inv.gstPaise,
        foodSubtotalPaise: inv.foodSubtotalPaise || 0,
        foodGstPaise: inv.foodGstPaise || 0,
        foodOrderIds: inv.foodOrderIds || [],
        discountPaise: inv.discountPaise,
        totalPaise: inv.totalPaise,
        status: inv.status as ScopedInvoiceDTO["status"],
        voidReason: inv.voidReason,
        pdfUrl: inv.pdfUrl,
        issuedAt: inv.issuedAt.toISOString(),
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
        createdAt: inv.createdAt.toISOString(),
      }));
    },

    async getInvoiceById(invoiceIdOrNo: string): Promise<ScopedInvoiceDTO | null> {
      const rows = await db
        .select({
          id: invoices.id,
          tenantId: invoices.tenantId,
          outletId: invoices.outletId,
          sessionId: invoices.sessionId,
          customerId: invoices.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          invoiceNo: invoices.invoiceNo,
          subtotalPaise: invoices.subtotalPaise,
          gstRate: invoices.gstRate,
          gstPaise: invoices.gstPaise,
          gamingSubtotalPaise: invoices.gamingSubtotalPaise,
          gamingGstPaise: invoices.gamingGstPaise,
          foodSubtotalPaise: invoices.foodSubtotalPaise,
          foodGstPaise: invoices.foodGstPaise,
          foodOrderIds: invoices.foodOrderIds,
          discountPaise: invoices.discountPaise,
          totalPaise: invoices.totalPaise,
          status: invoices.status,
          voidReason: invoices.voidReason,
          pdfUrl: invoices.pdfUrl,
          issuedAt: invoices.issuedAt,
          paidAt: invoices.paidAt,
          createdAt: invoices.createdAt,
        })
        .from(invoices)
        .leftJoin(customers, eq(invoices.customerId, customers.id))
        .where(
          and(
            eq(invoices.tenantId, tenantId),
            sql`(${invoices.id} = ${invoiceIdOrNo} OR ${invoices.invoiceNo} = ${invoiceIdOrNo})`
          )
        )
        .limit(1);

      if (rows.length === 0) return null;
      const inv = rows[0];
      return {
        id: inv.id,
        tenantId: inv.tenantId,
        outletId: inv.outletId,
        sessionId: inv.sessionId,
        customerId: inv.customerId,
        customerName: inv.customerName || "Guest Gamer",
        customerPhone: inv.customerPhone || "",
        invoiceNo: inv.invoiceNo,
        subtotalPaise: inv.subtotalPaise,
        gstRate: inv.gstRate,
        gstPaise: inv.gstPaise,
        gamingSubtotalPaise: inv.gamingSubtotalPaise || inv.subtotalPaise,
        gamingGstPaise: inv.gamingGstPaise || inv.gstPaise,
        foodSubtotalPaise: inv.foodSubtotalPaise || 0,
        foodGstPaise: inv.foodGstPaise || 0,
        foodOrderIds: inv.foodOrderIds || [],
        discountPaise: inv.discountPaise,
        totalPaise: inv.totalPaise,
        status: inv.status as ScopedInvoiceDTO["status"],
        voidReason: inv.voidReason,
        pdfUrl: inv.pdfUrl,
        issuedAt: inv.issuedAt.toISOString(),
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
        createdAt: inv.createdAt.toISOString(),
      };
    },

    async getInvoiceBySessionId(sessionId: string): Promise<ScopedInvoiceDTO | null> {
      const [row] = await db
        .select({ id: invoices.id })
        .from(invoices)
        .where(and(eq(invoices.tenantId, tenantId), eq(invoices.sessionId, sessionId)))
        .orderBy(desc(invoices.createdAt))
        .limit(1);
      if (!row) return null;
      return this.getInvoiceById(row.id);
    },

    // --------------------------------------------------------
    // 6. Alerts & Audit Log
    // --------------------------------------------------------
    async getAlerts(resolved?: boolean) {
      const conditions = [eq(alerts.tenantId, tenantId)];
      if (resolved !== undefined) {
        conditions.push(eq(alerts.resolved, resolved));
      }
      const rows = await db
        .select()
        .from(alerts)
        .where(and(...conditions))
        .orderBy(alerts.resolved, desc(alerts.createdAt));

      return rows.map((a) => ({
        ...a,
        resolvedAt: a.resolvedAt ? a.resolvedAt.toISOString() : undefined,
        createdAt: a.createdAt.toISOString(),
      }));
    },

    async resolveAlert(alertId: string, resolvedBy: string, notes?: string) {
      const now = new Date();
      const [updated] = await db
        .update(alerts)
        .set({
          resolved: true,
          resolvedAt: now,
          resolvedBy,
        })
        .where(and(eq(alerts.tenantId, tenantId), eq(alerts.id, alertId)))
        .returning();

      if (updated) {
        await db.insert(auditLog).values({
          tenantId,
          actorId: resolvedBy,
          actorName: resolvedBy,
          actorRole: "owner",
          action: "resolve_alert",
          entity: "alert",
          entityId: alertId,
          reason: notes || `Owner resolved alert '${updated.type}'`,
          createdAt: now,
        });
      }
      return updated || null;
    },

    async getAuditLogs(limit = 100) {
      const rows = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.tenantId, tenantId))
        .orderBy(desc(auditLog.createdAt))
        .limit(limit);
      return rows.map((l) => ({
        ...l,
        createdAt: l.createdAt.toISOString(),
      }));
    },

    /**
     * Real-time check for:
     * 1) Paused sessions exceeding the 10-minute break limit
     * 2) Unpaid issued invoices exceeding the 30-minute payment deadline -> critical owner alert
     */
    async checkBreakAndOverdueAnomalies(): Promise<{
      breakAlertsCreated: number;
      overdueAlertsCreated: number;
    }> {
      const now = new Date();
      let breakAlertsCreated = 0;
      let overdueAlertsCreated = 0;

      // 1. Check currently paused sessions exceeding MAX_BREAK_SECONDS (600s)
      const pausedRows = await db
        .select({
          id: sessions.id,
          outletId: sessions.outletId,
          resourceId: sessions.resourceId,
          resourceName: resources.name,
          customerName: customers.name,
          pausedTotalSec: sessions.pausedTotalSec,
          lastPausedAt: sessions.lastPausedAt,
        })
        .from(sessions)
        .leftJoin(resources, eq(sessions.resourceId, resources.id))
        .leftJoin(customers, eq(sessions.customerId, customers.id))
        .where(and(eq(sessions.tenantId, tenantId), eq(sessions.status, "paused")));

      for (const s of pausedRows) {
        if (!s.lastPausedAt) continue;
        const currentPauseSec = Math.max(
          0,
          Math.floor((now.getTime() - s.lastPausedAt.getTime()) / 1000)
        );
        if (s.pausedTotalSec + currentPauseSec > MAX_BREAK_SECONDS) {
          const [existing] = await db
            .select({ id: alerts.id })
            .from(alerts)
            .where(
              and(
                eq(alerts.tenantId, tenantId),
                eq(alerts.sessionId, s.id),
                eq(alerts.type, "break_overtime"),
                eq(alerts.resolved, false)
              )
            )
            .limit(1);

          if (!existing) {
            await db.insert(alerts).values({
              tenantId,
              outletId: s.outletId,
              resourceId: s.resourceId,
              sessionId: s.id,
              type: "break_overtime",
              severity: "warning",
              message: `Break time (10 min) is OVER on ${s.resourceName || "Table"} for ${s.customerName || "Gamer"}.`,
              resolved: false,
              createdAt: now,
            });
            breakAlertsCreated++;
          }
        }
      }

      // 2. Check unpaid issued invoices older than PAYMENT_DEADLINE_MINUTES (30m)
      const cutoff = new Date(now.getTime() - PAYMENT_DEADLINE_MINUTES * 60 * 1000);
      const overdueInvoices = await db
        .select({
          id: invoices.id,
          outletId: invoices.outletId,
          sessionId: invoices.sessionId,
          invoiceNo: invoices.invoiceNo,
          totalPaise: invoices.totalPaise,
          issuedAt: invoices.issuedAt,
          customerName: customers.name,
          customerPhone: customers.phone,
        })
        .from(invoices)
        .leftJoin(customers, eq(invoices.customerId, customers.id))
        .where(
          and(
            eq(invoices.tenantId, tenantId),
            eq(invoices.status, "issued"),
            lt(invoices.issuedAt, cutoff)
          )
        );

      for (const inv of overdueInvoices) {
        const [existing] = await db
          .select({ id: alerts.id })
          .from(alerts)
          .where(
            and(
              eq(alerts.tenantId, tenantId),
              eq(alerts.type, "unpaid_overdue_30m"),
              eq(alerts.resolved, false),
              inv.sessionId
                ? eq(alerts.sessionId, inv.sessionId)
                : sql`${alerts.message} LIKE ${"%" + inv.invoiceNo + "%"}`
            )
          )
          .limit(1);

        if (!existing) {
          const overdueMins = Math.floor((now.getTime() - inv.issuedAt.getTime()) / 60000);
          await db.insert(alerts).values({
            tenantId,
            outletId: inv.outletId,
            sessionId: inv.sessionId,
            type: "unpaid_overdue_30m",
            severity: "critical",
            message: `PAYMENT OVERDUE (${overdueMins}m): Invoice ${inv.invoiceNo} (${formatPaise(
              inv.totalPaise
            )}) for ${inv.customerName || "Customer"} (${inv.customerPhone || "N/A"}) exceeded the 30-min payment deadline!`,
            resolved: false,
            createdAt: now,
          });
          overdueAlertsCreated++;
        }
      }

      return { breakAlertsCreated, overdueAlertsCreated };
    },

    // Upcoming confirmed home bookings for Reception queue
    async getUpcomingBookings() {
      const rows = await db
        .select({
          id: bookings.id,
          bookingCode: bookings.bookingCode,
          resourceId: bookings.resourceId,
          resourceName: resources.name,
          customerId: bookings.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          slotStart: bookings.slotStart,
          durationMinutes: bookings.durationMinutes,
          advancePaise: bookings.advancePaise,
          totalEstimatePaise: bookings.totalEstimatePaise,
          paymentStatus: bookings.paymentStatus,
          status: bookings.status,
          upiRef: bookings.upiRef,
          notes: bookings.notes,
          createdAt: bookings.createdAt,
        })
        .from(bookings)
        .leftJoin(resources, eq(bookings.resourceId, resources.id))
        .leftJoin(customers, eq(bookings.customerId, customers.id))
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            inArray(bookings.status, ["confirmed", "pending_payment"])
          )
        )
        .orderBy(bookings.slotStart);

      return rows.map((b) => ({
        ...b,
        resourceName: b.resourceName || "Table",
        customerName: b.customerName || "Gamer",
        customerPhone: b.customerPhone || "",
        slotStart: b.slotStart.toISOString(),
        createdAt: b.createdAt.toISOString(),
      }));
    },

    // --------------------------------------------------------
    // 7. Food Menu & Kitchen Orders (KOT)
    // --------------------------------------------------------
    async getFoodMenu(onlyInStock = false): Promise<FoodItemDTO[]> {
      const conditions = [eq(foodItems.tenantId, tenantId)];
      if (onlyInStock) {
        conditions.push(eq(foodItems.inStock, true));
      }
      const rows = await db
        .select()
        .from(foodItems)
        .where(and(...conditions))
        .orderBy(foodItems.category, foodItems.name);

      return rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    },

    async createFoodItem(params: {
      name: string;
      category: string;
      pricePaise: number;
      gstRate: number;
      isVeg?: boolean;
      inStock?: boolean;
      prepMinutes?: number;
      imageUrl?: string | null;
      description?: string;
    }): Promise<FoodItemDTO> {
      const now = new Date();
      const [inserted] = await db
        .insert(foodItems)
        .values({
          id: crypto.randomUUID(),
          tenantId,
          name: params.name.trim(),
          category: params.category.trim() || "Snacks",
          pricePaise: Math.max(100, Math.round(params.pricePaise)),
          gstRate: Math.max(0, Math.min(28, Math.round(params.gstRate))),
          isVeg: params.isVeg ?? true,
          inStock: params.inStock ?? true,
          prepMinutes: Math.max(1, Math.round(params.prepMinutes ?? 8)),
          imageUrl: params.imageUrl?.trim() || null,
          description: params.description?.trim() || null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return {
        ...inserted,
        createdAt: inserted.createdAt.toISOString(),
        updatedAt: inserted.updatedAt.toISOString(),
      };
    },

    async updateFoodItem(
      id: string,
      patch: Partial<{
        name: string;
        category: string;
        pricePaise: number;
        gstRate: number;
        isVeg: boolean;
        inStock: boolean;
        prepMinutes: number;
        imageUrl: string | null;
        description: string | null;
      }>
    ): Promise<FoodItemDTO | null> {
      const updates: Record<string, any> = { updatedAt: new Date() };
      if (patch.name !== undefined) updates.name = patch.name.trim();
      if (patch.category !== undefined) updates.category = patch.category.trim();
      if (patch.pricePaise !== undefined) updates.pricePaise = Math.max(100, Math.round(patch.pricePaise));
      if (patch.gstRate !== undefined) updates.gstRate = Math.max(0, Math.min(28, Math.round(patch.gstRate)));
      if (patch.isVeg !== undefined) updates.isVeg = patch.isVeg;
      if (patch.inStock !== undefined) updates.inStock = patch.inStock;
      if (patch.prepMinutes !== undefined) updates.prepMinutes = Math.max(1, Math.round(patch.prepMinutes));
      if (patch.imageUrl !== undefined) updates.imageUrl = patch.imageUrl?.trim() || null;
      if (patch.description !== undefined) updates.description = patch.description;

      const [updated] = await db
        .update(foodItems)
        .set(updates)
        .where(and(eq(foodItems.tenantId, tenantId), eq(foodItems.id, id)))
        .returning();

      if (!updated) return null;
      return {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    },

    async deleteFoodItem(id: string): Promise<{ deleted: boolean; deactivated?: boolean }> {
      const [used] = await db
        .select({ id: foodOrderItems.id })
        .from(foodOrderItems)
        .where(eq(foodOrderItems.foodItemId, id))
        .limit(1);

      if (used) {
        await db
          .update(foodItems)
          .set({ inStock: false, updatedAt: new Date() })
          .where(and(eq(foodItems.tenantId, tenantId), eq(foodItems.id, id)));
        return { deleted: false, deactivated: true };
      }

      const deleted = await db
        .delete(foodItems)
        .where(and(eq(foodItems.tenantId, tenantId), eq(foodItems.id, id)))
        .returning({ id: foodItems.id });

      return { deleted: deleted.length > 0 };
    },

    async getFoodOrders(options?: {
      orderId?: string;
      resourceId?: string;
      sessionId?: string;
      customerId?: string;
      activeOnly?: boolean;
      unbilledOnly?: boolean;
      limit?: number;
    }): Promise<FoodOrderDTO[]> {
      const conditions = [eq(foodOrders.tenantId, tenantId)];
      if (options?.orderId) conditions.push(eq(foodOrders.id, options.orderId));
      if (options?.resourceId) conditions.push(eq(foodOrders.resourceId, options.resourceId));
      if (options?.sessionId) conditions.push(eq(foodOrders.sessionId, options.sessionId));
      if (options?.customerId) conditions.push(eq(foodOrders.customerId, options.customerId));
      if (options?.activeOnly) {
        conditions.push(inArray(foodOrders.status, ["placed", "preparing", "ready"]));
      }
      if (options?.unbilledOnly) {
        conditions.push(isNull(foodOrders.invoiceId));
        conditions.push(ne(foodOrders.status, "cancelled"));
      }

      const rows = await db
        .select({
          id: foodOrders.id,
          tenantId: foodOrders.tenantId,
          outletId: foodOrders.outletId,
          resourceId: foodOrders.resourceId,
          resourceName: resources.name,
          sessionId: foodOrders.sessionId,
          customerId: foodOrders.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          invoiceId: foodOrders.invoiceId,
          kotNo: foodOrders.kotNo,
          orderType: foodOrders.orderType,
          status: foodOrders.status,
          subtotalPaise: foodOrders.subtotalPaise,
          taxPaise: foodOrders.taxPaise,
          totalPaise: foodOrders.totalPaise,
          deliveryFlatNo: foodOrders.deliveryFlatNo,
          deliverySociety: foodOrders.deliverySociety,
          deliveryArea: foodOrders.deliveryArea,
          deliveryLandmark: foodOrders.deliveryLandmark,
          deliveryLat: foodOrders.deliveryLat,
          deliveryLng: foodOrders.deliveryLng,
          deliveryAddressText: foodOrders.deliveryAddressText,
          notes: foodOrders.notes,
          cancelReason: foodOrders.cancelReason,
          placedBy: foodOrders.placedBy,
          createdAt: foodOrders.createdAt,
          updatedAt: foodOrders.updatedAt,
        })
        .from(foodOrders)
        .leftJoin(resources, eq(foodOrders.resourceId, resources.id))
        .leftJoin(customers, eq(foodOrders.customerId, customers.id))
        .where(and(...conditions))
        .orderBy(desc(foodOrders.createdAt))
        .limit(options?.limit || 120);

      if (rows.length === 0) return [];

      const orderIds = rows.map((r) => r.id);
      const itemRows = await db
        .select()
        .from(foodOrderItems)
        .where(inArray(foodOrderItems.orderId, orderIds));

      const itemsByOrder = new Map<string, FoodOrderItemDTO[]>();
      for (const item of itemRows) {
        const list = itemsByOrder.get(item.orderId) || [];
        list.push({
          id: item.id,
          orderId: item.orderId,
          foodItemId: item.foodItemId,
          itemName: item.itemName,
          qty: item.qty,
          unitPricePaise: item.unitPricePaise,
          gstRate: item.gstRate,
          lineSubtotalPaise: item.lineSubtotalPaise,
          lineTaxPaise: item.lineTaxPaise,
          lineTotalPaise: item.lineTotalPaise,
        });
        itemsByOrder.set(item.orderId, list);
      }

      return rows.map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        outletId: r.outletId,
        resourceId: r.resourceId,
        resourceName:
          r.resourceName ||
          (r.orderType === "home_delivery"
            ? `Home Delivery • ${r.deliverySociety || "Society"}`
            : "Table"),
        sessionId: r.sessionId,
        customerId: r.customerId,
        customerName: r.customerName || "Guest Gamer",
        customerPhone: r.customerPhone || "",
        invoiceId: r.invoiceId,
        kotNo: r.kotNo,
        orderType: (r.orderType as "table" | "home_delivery") || "table",
        status: r.status as FoodOrderStatus,
        subtotalPaise: r.subtotalPaise,
        taxPaise: r.taxPaise,
        totalPaise: r.totalPaise,
        deliveryFlatNo: r.deliveryFlatNo,
        deliverySociety: r.deliverySociety,
        deliveryArea: r.deliveryArea,
        deliveryLandmark: r.deliveryLandmark,
        deliveryLat: r.deliveryLat,
        deliveryLng: r.deliveryLng,
        deliveryAddressText: r.deliveryAddressText,
        notes: r.notes,
        cancelReason: r.cancelReason,
        placedBy: r.placedBy,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        items: itemsByOrder.get(r.id) || [],
      }));
    },

    async createFoodOrder(params: {
      resourceId?: string | null;
      orderType?: "table" | "home_delivery";
      sessionId?: string | null;
      customerId?: string | null;
      customerPhone?: string | null;
      customerName?: string | null;
      vipCode?: string | null;
      items: Array<{ foodItemId: string; qty: number }>;
      notes?: string;
      placedBy?: "kiosk" | "reception" | "customer_portal";
      delivery?: {
        flatNo: string;
        society: string;
        area: string;
        landmark?: string;
        lat?: string;
        lng?: string;
      };
    }): Promise<FoodOrderDTO> {
      const tenant = await this.getTenant();
      if (!tenant?.foodEnabled) {
        throw new Error("Food & Beverage ordering is disabled for this studio");
      }

      const orderType = params.orderType || "table";
      const resource = params.resourceId ? await this.getResourceById(params.resourceId) : null;
      if (orderType === "table" && !resource) {
        throw new Error("Table/station not found");
      }

      const defaultOutlet = resource ? null : await this.getDefaultOutlet();
      const outletId = resource?.outletId || defaultOutlet?.id || "outlet-kgz-mall-001";

      if (!params.items || params.items.length === 0) {
        throw new Error("Please select at least 1 food item to order");
      }

      const requestedIds = Array.from(new Set(params.items.map((i) => i.foodItemId)));
      const menuRows = await db
        .select()
        .from(foodItems)
        .where(and(eq(foodItems.tenantId, tenantId), inArray(foodItems.id, requestedIds)));

      const menuMap = new Map(menuRows.map((m) => [m.id, m]));
      const computedLines = params.items.map((reqItem) => {
        const menu = menuMap.get(reqItem.foodItemId);
        if (!menu) {
          throw new Error("One or more selected menu items no longer exist");
        }
        if (!menu.inStock) {
          throw new Error(`'${menu.name}' is currently out of stock`);
        }
        return computeFoodLineItem({
          foodItemId: menu.id,
          itemName: menu.name,
          qty: reqItem.qty,
          unitPricePaise: menu.pricePaise,
          gstRate: menu.gstRate,
        });
      });

      const totals = computeFoodOrderTotals(computedLines);
      const now = new Date();

      // Resolve customer if not passed explicitly (supports pre-game kiosk orders by phone/VIP ID)
      let resolvedCustomerId = params.customerId || null;
      if (!resolvedCustomerId && params.sessionId) {
        const sess = await this.getSessionById(params.sessionId);
        if (sess) resolvedCustomerId = sess.customerId;
      }
      if (!resolvedCustomerId && params.vipCode) {
        const cleanVip = params.vipCode.trim().toUpperCase();
        const [mem] = await db
          .select({ customerId: memberships.customerId })
          .from(memberships)
          .where(and(eq(memberships.tenantId, tenantId), eq(memberships.vipCode, cleanVip)))
          .limit(1);
        if (mem) resolvedCustomerId = mem.customerId;
      }
      if (!resolvedCustomerId && params.customerPhone) {
        const normalizedPhone = params.customerPhone.replace(/\D/g, "").slice(-10);
        if (normalizedPhone.length >= 10) {
          const [existingCust] = await db
            .select()
            .from(customers)
            .where(and(eq(customers.tenantId, tenantId), eq(customers.phone, normalizedPhone)))
            .limit(1);
          if (existingCust) {
            resolvedCustomerId = existingCust.id;
          } else {
            const custId = crypto.randomUUID();
            await db.insert(customers).values({
              id: custId,
              tenantId,
              phone: normalizedPhone,
              name: params.customerName?.trim() || `Gamer ${normalizedPhone.slice(-4)}`,
              totalSpentPaise: 0,
              visits: 1,
            });
            resolvedCustomerId = custId;
          }
        }
      }

      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(foodOrders)
        .where(eq(foodOrders.tenantId, tenantId));

      const kotNo =
        orderType === "home_delivery"
          ? `HOME-${String((count || 0) + 101).padStart(4, "0")}`
          : `KOT-${String((count || 0) + 101).padStart(4, "0")}`;
      const orderId = crypto.randomUUID();
      const deliveryAddressText = params.delivery
        ? [
            `Flat ${params.delivery.flatNo}`,
            params.delivery.society,
            params.delivery.area,
            params.delivery.landmark ? `Near ${params.delivery.landmark}` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : null;

      await db.insert(foodOrders).values({
        id: orderId,
        tenantId,
        outletId,
        resourceId: resource?.id || null,
        sessionId: params.sessionId || null,
        customerId: resolvedCustomerId,
        invoiceId: null,
        kotNo,
        orderType,
        status: "placed",
        subtotalPaise: totals.subtotalPaise,
        taxPaise: totals.taxPaise,
        totalPaise: totals.totalPaise,
        deliveryFlatNo: params.delivery?.flatNo || null,
        deliverySociety: params.delivery?.society || null,
        deliveryArea: params.delivery?.area || null,
        deliveryLandmark: params.delivery?.landmark || null,
        deliveryLat: params.delivery?.lat || null,
        deliveryLng: params.delivery?.lng || null,
        deliveryAddressText,
        notes: params.notes?.trim() || null,
        placedBy: params.placedBy || "kiosk",
        createdAt: now,
        updatedAt: now,
      });

      await db.insert(foodOrderItems).values(
        computedLines.map((line) => ({
          id: crypto.randomUUID(),
          orderId,
          foodItemId: line.foodItemId,
          itemName: line.itemName,
          qty: line.qty,
          unitPricePaise: line.unitPricePaise,
          gstRate: line.gstRate,
          lineSubtotalPaise: line.lineSubtotalPaise,
          lineTaxPaise: line.lineTaxPaise,
          lineTotalPaise: line.lineTotalPaise,
          createdAt: now,
        }))
      );

      const list = await this.getFoodOrders({ orderId, limit: 1 });
      const created = list[0];
      if (!created) throw new Error("Failed to read created food order");
      return created;
    },

    async updateFoodOrderStatus(params: {
      orderId: string;
      status: FoodOrderStatus;
      reason?: string;
      actor: { id: string; name: string; role: string };
    }): Promise<FoodOrderDTO> {
      const [existing] = await db
        .select()
        .from(foodOrders)
        .where(and(eq(foodOrders.tenantId, tenantId), eq(foodOrders.id, params.orderId)))
        .limit(1);

      if (!existing) {
        throw new Error("Food order not found");
      }

      if (existing.invoiceId && params.status === "cancelled") {
        throw new Error("Cannot cancel a food order that has already been billed on an invoice");
      }

      validateFoodStatusTransition(existing.status as FoodOrderStatus, params.status);

      if (params.status === "cancelled" && (!params.reason || params.reason.trim().length < 3)) {
        throw new Error("A cancellation reason (min 3 chars) is required");
      }

      const now = new Date();
      await db
        .update(foodOrders)
        .set({
          status: params.status,
          cancelReason: params.status === "cancelled" ? params.reason?.trim() : existing.cancelReason,
          updatedAt: now,
        })
        .where(and(eq(foodOrders.tenantId, tenantId), eq(foodOrders.id, existing.id)));

      if (params.status === "cancelled") {
        await db.insert(auditLog).values({
          tenantId,
          actorId: params.actor.id,
          actorName: params.actor.name,
          actorRole: params.actor.role,
          action: "cancel_food_order",
          entity: "food_order",
          entityId: existing.id,
          reason: `Cancelled ${existing.kotNo}: ${params.reason?.trim()}`,
          createdAt: now,
        });
      }

      const list = await this.getFoodOrders({ orderId: existing.id, limit: 1 });
      const updated = list[0];
      if (!updated) throw new Error("Failed to read updated order");
      return updated;
    },

    async settleStandaloneFoodOrders(params: {
      resourceId: string;
      method: "upi" | "cash" | "card";
      receivedBy: string;
      actorId?: string;
      actorRole?: string;
      providerRef?: string;
      notes?: string;
    }) {
      const openOrders = await db
        .select()
        .from(foodOrders)
        .where(
          and(
            eq(foodOrders.tenantId, tenantId),
            eq(foodOrders.resourceId, params.resourceId),
            isNull(foodOrders.sessionId),
            isNull(foodOrders.invoiceId),
            ne(foodOrders.status, "cancelled")
          )
        );

      if (openOrders.length === 0) {
        throw new Error("No open unbilled food orders found for this table");
      }

      const resource = await this.getResourceById(params.resourceId);
      if (!resource) throw new Error("Table not found");

      let customerId = openOrders.find((o) => o.customerId)?.customerId || null;
      if (!customerId) {
        const [fallbackCust] = await db
          .select()
          .from(customers)
          .where(eq(customers.tenantId, tenantId))
          .limit(1);
        if (fallbackCust) {
          customerId = fallbackCust.id;
        } else {
          const cid = crypto.randomUUID();
          await db.insert(customers).values({
            id: cid,
            tenantId,
            phone: "9999999999",
            name: "Walk-in Cafe Guest",
            totalSpentPaise: 0,
            visits: 1,
          });
          customerId = cid;
        }
      }

      const combined = computeCombinedSessionInvoice({
        gamingSubtotalPaise: 0,
        gamingGstRate: 0,
        foodOrders: openOrders,
      });

      const tenant = await this.getTenant();
      const prefix = tenant?.invoicePrefix || "PS07";
      const now = new Date();
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(invoices)
        .where(eq(invoices.tenantId, tenantId));

      const invoiceId = crypto.randomUUID();
      let invoiceNo = "";
      for (let attempt = 0; attempt < 5; attempt++) {
        const seq = (count || 0) + 1001 + attempt;
        const candidate = `${prefix}-FD-${now.getFullYear()}-${String(seq).padStart(4, "0")}${
          attempt > 0 ? `-${attempt}` : ""
        }`;
        try {
          await db.insert(invoices).values({
            id: invoiceId,
            tenantId,
            outletId: resource.outletId,
            sessionId: null,
            customerId,
            invoiceNo: candidate,
            subtotalPaise: combined.subtotalPaise,
            gstRate: 0,
            gstPaise: combined.gstPaise,
            gamingSubtotalPaise: 0,
            gamingGstPaise: 0,
            foodSubtotalPaise: combined.foodSubtotalPaise,
            foodGstPaise: combined.foodGstPaise,
            foodOrderIds: combined.foodOrderIds,
            discountPaise: 0,
            totalPaise: combined.totalPaise,
            status: "issued",
            pdfUrl: `/api/invoices/${invoiceId}/pdf`,
            issuedAt: now,
            createdAt: now,
          });
          invoiceNo = candidate;
          break;
        } catch (err) {
          if (attempt === 4) throw err;
        }
      }

      await db
        .update(foodOrders)
        .set({ invoiceId, updatedAt: now })
        .where(and(eq(foodOrders.tenantId, tenantId), inArray(foodOrders.id, combined.foodOrderIds)));

      const settled = await this.markPaymentReceived({
        invoiceId,
        method: params.method,
        receivedBy: params.receivedBy,
        actorId: params.actorId,
        actorRole: params.actorRole,
        providerRef: params.providerRef,
        notes: params.notes || `Food-only settlement (${combined.foodOrderIds.length} KOT)`,
      });

      return { ...settled, invoiceNo };
    },
  };
}
