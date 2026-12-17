import { describe, it, expect } from "vitest";
import { paiseToRupees, rupeesToPaise, computeGst, applyDiscount } from "../lib/domain/money";
import { computeCharge, PricingPlanConfig, AVAILABLE_MEMBERSHIP_PLANS } from "../lib/domain/pricing";
import {
  computeFoodLineItem,
  computeFoodOrderTotals,
  computeCombinedSessionInvoice,
  validateFoodStatusTransition,
} from "../lib/domain/food";
import { renderInvoicePdfBuffer, renderQaGuidePdfBuffer } from "../lib/pdf/pdf-lib-renderers";
import {
  validateSessionTransition,
  canTransition,
  SessionDomainError,
  computeElapsedFromEvents,
  SessionTimelineEvent,
} from "../lib/domain/session-machine";

describe("Money Utilities", () => {
  it("converts between rupees and paise accurately", () => {
    expect(paiseToRupees(30000)).toBe(300);
    expect(rupeesToPaise(199.5)).toBe(19950);
  });

  it("calculates 18% GST correctly on paise", () => {
    const { subtotalPaise, gstPaise, totalPaise } = computeGst(10000, 18);
    expect(subtotalPaise).toBe(10000);
    expect(gstPaise).toBe(1800);
    expect(totalPaise).toBe(11800);
  });

  it("applies discounts without dropping below zero", () => {
    expect(applyDiscount(5000, 2000)).toBe(3000);
    expect(applyDiscount(5000, 7000)).toBe(0);
  });
});

describe("Pricing Engine", () => {
  const standardHourlyPlan: PricingPlanConfig = {
    type: "hourly",
    ratePaise: 30000, // ₹300/hr
    minChargePaise: 5000, // ₹50 min charge
    billingIncrementMin: 15,
    rounding: "up",
    graceMin: 3,
  };

  it("bills exactly 1 hour at 30000 paise (₹300)", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = new Date("2026-01-01T11:00:00Z");

    const result = computeCharge({
      plan: standardHourlyPlan,
      startedAt: start,
      endedAt: end,
    });

    expect(result.rawMinutes).toBe(60);
    expect(result.billableMinutes).toBe(60);
    expect(result.subtotalPaise).toBe(30000);
    expect(result.minChargeApplied).toBe(false);
  });

  it("respects grace minutes (17 mins with 15 min increment and 3 min grace bills 15 min)", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = new Date("2026-01-01T10:17:00Z"); // 17 mins elapsed = 15m + 2m (<= 3m grace)

    const result = computeCharge({
      plan: standardHourlyPlan,
      startedAt: start,
      endedAt: end,
    });

    expect(result.rawMinutes).toBe(17);
    expect(result.billableMinutes).toBe(15);
    expect(result.subtotalPaise).toBe(7500); // 15 mins of ₹300 = ₹75
  });

  it("applies minimum charge if computed charge is lower", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = new Date("2026-01-01T10:05:00Z"); // 5 mins

    const result = computeCharge({
      plan: standardHourlyPlan,
      startedAt: start,
      endedAt: end,
    });

    // 15 min base would be ₹75, but let's test a plan with higher min charge
    const highMinPlan: PricingPlanConfig = {
      ...standardHourlyPlan,
      minChargePaise: 10000, // ₹100 min charge
    };

    const minResult = computeCharge({
      plan: highMinPlan,
      startedAt: start,
      endedAt: end,
    });

    expect(minResult.minChargeApplied).toBe(true);
    expect(minResult.subtotalPaise).toBe(10000);
  });

  it("deducts membership minutes completely when sufficient balance exists", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = new Date("2026-01-01T11:00:00Z"); // 60 mins

    const result = computeCharge({
      plan: standardHourlyPlan,
      startedAt: start,
      endedAt: end,
      membershipMinutesAvailable: 120,
    });

    expect(result.billableMinutes).toBe(60);
    expect(result.membershipDeductedMinutes).toBe(60);
    expect(result.billableMinutesAfterMembership).toBe(0);
    expect(result.subtotalPaise).toBe(0);
  });

  it("handles partial membership deduction", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = new Date("2026-01-01T11:30:00Z"); // 90 mins

    const result = computeCharge({
      plan: standardHourlyPlan,
      startedAt: start,
      endedAt: end,
      membershipMinutesAvailable: 60,
    });

    expect(result.billableMinutes).toBe(90);
    expect(result.membershipDeductedMinutes).toBe(60);
    expect(result.billableMinutesAfterMembership).toBe(30);
    expect(result.subtotalPaise).toBe(15000); // 30 mins = ₹150
  });

  it("applies peak hour surge multiplier when rules match", () => {
    // Friday (day 5) at 19:00 (7 PM)
    const start = new Date("2026-01-02T19:00:00+05:30");
    const end = new Date("2026-01-02T20:00:00+05:30");

    const peakPlan: PricingPlanConfig = {
      ...standardHourlyPlan,
      peakRules: {
        enabled: true,
        peakMultiplier: 1.2, // 20% surge
        startHour: 18,
        endHour: 23,
        days: [5, 6, 0],
      },
    };

    const result = computeCharge({
      plan: peakPlan,
      startedAt: start,
      endedAt: end,
    });

    expect(result.isPeak).toBe(true);
    expect(result.peakMultiplier).toBe(1.2);
    expect(result.subtotalPaise).toBe(36000); // ₹300 * 1.2 = ₹360 = 36000 paise
  });
});

describe("Session State Machine", () => {
  it("allows legal forward transitions", () => {
    expect(canTransition("idle", "active")).toBe(true);
    expect(canTransition("active", "paused")).toBe(true);
    expect(canTransition("paused", "active")).toBe(true);
    expect(canTransition("active", "stopping")).toBe(true);
    expect(canTransition("stopping", "billed")).toBe(true);
    expect(canTransition("billed", "paid")).toBe(true);
  });

  it("throws on illegal transitions", () => {
    expect(() => validateSessionTransition("idle", "paid")).toThrow(SessionDomainError);
    expect(() => validateSessionTransition("paid", "active")).toThrow(SessionDomainError);
    expect(() => validateSessionTransition("idle", "paused")).toThrow(SessionDomainError);
  });

  it("computes exact elapsed active vs paused seconds from event sequence", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const t1 = new Date("2026-01-01T10:30:00Z"); // paused after 30 mins
    const t2 = new Date("2026-01-01T10:40:00Z"); // resumed after 10 mins pause
    const t3 = new Date("2026-01-01T11:00:00Z"); // stop requested after another 20 mins

    const events: SessionTimelineEvent[] = [
      { eventType: "start", serverTimestamp: t0, actorRole: "customer" },
      { eventType: "pause", serverTimestamp: t1, actorRole: "customer" },
      { eventType: "resume", serverTimestamp: t2, actorRole: "customer" },
      { eventType: "stop_requested", serverTimestamp: t3, actorRole: "customer" },
    ];

    const result = computeElapsedFromEvents(events, t3);
    expect(result.activeSeconds).toBe(50 * 60); // 30m + 20m = 50m active
    expect(result.pausedSeconds).toBe(10 * 60); // 10m paused
    expect(result.currentState).toBe("stopping");
  });
});

describe("Break Limits & VIP Membership Catalog", () => {
  it("caps free break exclusion at 10 minutes (600s) so excess pause counts as play time", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = new Date("2026-01-01T10:25:00Z"); // 25 total minutes elapsed
    const rawPauseSec = 15 * 60; // 15-minute break taken
    const cappedPauseSec = Math.min(600, rawPauseSec); // 10-minute max free break

    const plan: PricingPlanConfig = {
      type: "hourly",
      ratePaise: 30000,
      minChargePaise: 5000,
      billingIncrementMin: 15,
      rounding: "up",
      graceMin: 3,
    };

    const result = computeCharge({
      plan,
      startedAt: start,
      endedAt: end,
      pausedSec: cappedPauseSec,
    });

    // 25 mins total - 10 mins free break = 15 mins billable (5 mins break overtime billed!)
    expect(result.rawMinutes).toBe(15);
    expect(result.billableMinutes).toBe(15);
    expect(result.subtotalPaise).toBe(7500);
  });

  it("provides valid positive-price VIP packages for online & kiosk issue", () => {
    expect(AVAILABLE_MEMBERSHIP_PLANS.length).toBeGreaterThanOrEqual(4);
    for (const pack of AVAILABLE_MEMBERSHIP_PLANS) {
      expect(pack.includedHours).toBeGreaterThan(0);
      expect(pack.pricePaise).toBeGreaterThan(0);
      expect(pack.validityDays).toBeGreaterThan(0);
    }
  });

  it("increases live charge continuously every second under pro-rata per-minute billing (rounding: 'none')", () => {
    const proRataPlan: PricingPlanConfig = {
      type: "hourly",
      ratePaise: 30000, // ₹300/hr = ₹5/min
      minChargePaise: 0,
      billingIncrementMin: 1,
      rounding: "none",
      graceMin: 0,
    };
    const start = new Date("2026-01-01T10:00:00Z");
    const c8s = computeCharge({ plan: proRataPlan, startedAt: start, endedAt: new Date("2026-01-01T10:00:08Z") });
    const c60s = computeCharge({ plan: proRataPlan, startedAt: start, endedAt: new Date("2026-01-01T10:01:00Z") });
    const c92s = computeCharge({ plan: proRataPlan, startedAt: start, endedAt: new Date("2026-01-01T10:01:32Z") });

    expect(c8s.subtotalPaise).toBe(67); // ₹0.67
    expect(c60s.subtotalPaise).toBe(500); // ₹5.00
    expect(c92s.subtotalPaise).toBe(767); // ₹7.67
    expect(c92s.subtotalPaise).toBeGreaterThan(c60s.subtotalPaise);
    expect(c60s.subtotalPaise).toBeGreaterThan(c8s.subtotalPaise);
  });
});

describe("Serverless PDF Generation (pdf-lib)", () => {
  it("renders valid %PDF bytes for tax invoice without filesystem font dependencies", async () => {
    const bytes = await renderInvoicePdfBuffer({
      invoiceNo: "PS07-2026-1001",
      issueDate: "13 Dec 2026, 10:00 PM",
      tenantName: "Ps07 Gaming Arena",
      outletName: "Nexus Mall Flagship Arena",
      gstin: "07AAACK1234F1Z8",
      upiVpa: "ps07gaming@upi",
      customerPhone: "9820012345",
      customerName: "Aarav Sharma",
      tableName: "Snooker Table 1",
      resourceTypeName: "snooker",
      startedAt: "09:00 PM",
      endedAt: "10:00 PM",
      durationMinutes: 60,
      planName: "Snooker Hourly Standard",
      rateDescription: "₹300 / hour",
      subtotalPaise: 30000,
      gstPaise: 5400,
      totalPaise: 35400,
      paymentMethod: "upi",
      status: "paid",
    });
    const head = Buffer.from(bytes.slice(0, 5)).toString("utf8");
    expect(head).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1500);
  });

  it("renders valid %PDF bytes for QA testing guide", async () => {
    const bytes = await renderQaGuidePdfBuffer();
    const head = Buffer.from(bytes.slice(0, 5)).toString("utf8");
    expect(head).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
  });

  it("renders valid %PDF bytes for combined Gaming + Food Tax Invoice", async () => {
    const bytes = await renderInvoicePdfBuffer({
      invoiceNo: "PS07-2026-1099",
      issueDate: "17 Dec 2026, 08:30 PM",
      tenantName: "Ps07 Gaming Arena",
      outletName: "Nexus Mall Flagship Arena",
      gstin: "07AAACK1234F1Z8",
      upiVpa: "ps07gaming@upi",
      customerPhone: "9820012345",
      customerName: "Rohan Verma",
      tableName: "Snooker Table 1",
      resourceTypeName: "snooker",
      startedAt: "07:30 PM",
      endedAt: "08:30 PM",
      durationMinutes: 60,
      planName: "Standard Hourly",
      rateDescription: "₹300 / hour",
      subtotalPaise: 54000,
      gstPaise: 7420,
      gamingSubtotalPaise: 30000,
      gamingGstRate: 18,
      gamingGstPaise: 5400,
      foodSubtotalPaise: 24000,
      foodGstPaise: 2020,
      foodItems: [
        {
          kotNo: "KOT-0101",
          itemName: "Red Bull Energy Drink",
          qty: 1,
          unitPricePaise: 14000,
          gstRate: 18,
          lineSubtotalPaise: 14000,
          lineTaxPaise: 2520,
          lineTotalPaise: 16520,
        },
        {
          kotNo: "KOT-0101",
          itemName: "Classic Cold Coffee",
          qty: 1,
          unitPricePaise: 12000,
          gstRate: 5,
          lineSubtotalPaise: 12000,
          lineTaxPaise: 600,
          lineTotalPaise: 12600,
        },
      ],
      totalPaise: 61420,
      paymentMethod: "upi",
      status: "paid",
    });
    const head = Buffer.from(bytes.slice(0, 5)).toString("utf8");
    expect(head).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
  });
});

describe("Cafe / Food Split-Tax Engine & KOT Transitions", () => {
  it("computes exact integer-paise taxes per item (5% cafe vs 18% beverage)", () => {
    const coffee = computeFoodLineItem({
      foodItemId: "f-coffee",
      itemName: "Classic Cold Coffee",
      qty: 2,
      unitPricePaise: 12000, // ₹120 x 2 = ₹240
      gstRate: 5,
    });
    const redbull = computeFoodLineItem({
      foodItemId: "f-rb",
      itemName: "Red Bull",
      qty: 1,
      unitPricePaise: 14000, // ₹140 x 1
      gstRate: 18,
    });
    expect(coffee.lineSubtotalPaise).toBe(24000);
    expect(coffee.lineTaxPaise).toBe(1200); // 5% of ₹240 = ₹12
    expect(redbull.lineSubtotalPaise).toBe(14000);
    expect(redbull.lineTaxPaise).toBe(2520); // 18% of ₹140 = ₹25.20

    const orderTotals = computeFoodOrderTotals([coffee, redbull]);
    expect(orderTotals.subtotalPaise).toBe(38000);
    expect(orderTotals.taxPaise).toBe(3720);
    expect(orderTotals.totalPaise).toBe(41720);
  });

  it("aggregates gaming + non-cancelled food orders accurately while ignoring cancelled KOTs", () => {
    const combined = computeCombinedSessionInvoice({
      gamingSubtotalPaise: 30000, // ₹300 gaming
      gamingGstRate: 18, // ₹54 GST
      foodOrders: [
        { id: "k1", status: "delivered", subtotalPaise: 38000, taxPaise: 3720 },
        { id: "k2", status: "cancelled", subtotalPaise: 15000, taxPaise: 750 },
      ],
    });
    expect(combined.gamingSubtotalPaise).toBe(30000);
    expect(combined.gamingGstPaise).toBe(5400);
    expect(combined.foodSubtotalPaise).toBe(38000);
    expect(combined.foodGstPaise).toBe(3720);
    expect(combined.subtotalPaise).toBe(68000);
    expect(combined.gstPaise).toBe(9120);
    expect(combined.totalPaise).toBe(77120);
    expect(combined.foodOrderIds).toEqual(["k1"]);
  });

  it("enforces legal KOT workflow transitions", () => {
    expect(() => validateFoodStatusTransition("placed", "preparing")).not.toThrow();
    expect(() => validateFoodStatusTransition("preparing", "ready")).not.toThrow();
    expect(() => validateFoodStatusTransition("ready", "delivered")).not.toThrow();
    expect(() => validateFoodStatusTransition("delivered", "cancelled")).toThrow();
    expect(() => validateFoodStatusTransition("cancelled", "ready")).toThrow();
  });
});


