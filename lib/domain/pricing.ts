export interface PricingPlanConfig {
  type: "hourly" | "per_minute" | "per_frame" | "package" | "membership";
  ratePaise: number; // For hourly, paise per hour. For per_minute, paise per min.
  minChargePaise: number;
  billingIncrementMin: number; // e.g., 15 mins
  rounding: "up" | "nearest" | "none";
  graceMin: number; // e.g., 3 mins grace before entering next increment
  peakRules?: {
    enabled: boolean;
    peakMultiplier: number; // e.g., 1.25 for 25% peak surge
    startHour: number; // 0-23
    endHour: number; // 0-23
    days: number[]; // 0=Sunday, 6=Saturday
  };
}

export const DEFAULT_PRICING_PLANS: (PricingPlanConfig & { id: string; resourceTypeCode: string; name: string })[] = [
  {
    id: "plan-snooker-standard",
    resourceTypeCode: "snooker",
    name: "Snooker Hourly Standard",
    type: "hourly",
    ratePaise: 30000,
    minChargePaise: 0,
    billingIncrementMin: 1,
    rounding: "none",
    graceMin: 0,
    peakRules: {
      enabled: true,
      peakMultiplier: 1.25,
      startHour: 18,
      endHour: 23,
      days: [5, 6, 0],
    },
  },
  {
    id: "plan-pool-standard",
    resourceTypeCode: "pool",
    name: "English Pool Hourly",
    type: "hourly",
    ratePaise: 20000,
    minChargePaise: 0,
    billingIncrementMin: 1,
    rounding: "none",
    graceMin: 0,
  },
  {
    id: "plan-ps5-standard",
    resourceTypeCode: "ps5",
    name: "PS5 Pro Lounge Gaming",
    type: "hourly",
    ratePaise: 15000,
    minChargePaise: 0,
    billingIncrementMin: 1,
    rounding: "none",
    graceMin: 0,
    peakRules: {
      enabled: true,
      peakMultiplier: 1.2,
      startHour: 17,
      endHour: 22,
      days: [5, 6, 0],
    },
  },
  {
    id: "plan-tt-standard",
    resourceTypeCode: "table_tennis",
    name: "Table Tennis Olympic",
    type: "hourly",
    ratePaise: 12000,
    minChargePaise: 0,
    billingIncrementMin: 1,
    rounding: "none",
    graceMin: 0,
  },
  {
    id: "plan-carrom-standard",
    resourceTypeCode: "carrom",
    name: "Carrom Board Standard",
    type: "hourly",
    ratePaise: 8000,
    minChargePaise: 0,
    billingIncrementMin: 1,
    rounding: "none",
    graceMin: 0,
  },
];

export interface ComputeChargeInput {
  plan: PricingPlanConfig;
  startedAt: Date | string;
  endedAt?: Date | string | null;
  pausedSec?: number;
  now?: Date;
  membershipMinutesAvailable?: number;
}

export interface ComputeChargeResult {
  totalElapsedSeconds: number;
  rawMinutes: number;
  billableMinutes: number;
  membershipDeductedMinutes: number;
  billableMinutesAfterMembership: number;
  baseChargePaise: number;
  isPeak: boolean;
  peakMultiplier: number;
  subtotalPaise: number;
  minChargeApplied: boolean;
}

export function computeCharge(input: ComputeChargeInput): ComputeChargeResult {
  const { plan, startedAt, endedAt, pausedSec = 0, now = new Date(), membershipMinutesAvailable = 0 } = input;

  const start = new Date(startedAt);
  const end = endedAt ? new Date(endedAt) : now;

  const rawSeconds = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000) - pausedSec);
  const rawMinutes = rawSeconds / 60;

  if (rawSeconds <= 0) {
    return {
      totalElapsedSeconds: 0,
      rawMinutes: 0,
      billableMinutes: 0,
      membershipDeductedMinutes: 0,
      billableMinutesAfterMembership: 0,
      baseChargePaise: 0,
      isPeak: false,
      peakMultiplier: 1,
      subtotalPaise: 0,
      minChargeApplied: false,
    };
  }

  // 1. Calculate billable minutes according to billing increment & rounding mode
  let billableMinutes = 0;
  const inc = Math.max(1, plan.billingIncrementMin || 1);

  if (plan.rounding === "none") {
    billableMinutes = rawMinutes;
  } else if (plan.rounding === "nearest") {
    billableMinutes = Math.round(rawMinutes / inc) * inc;
  } else {
    // "up" (default enterprise billing) with grace period
    const fullIncrements = Math.floor(rawMinutes / inc);
    const remainder = rawMinutes % inc;

    if (remainder <= plan.graceMin) {
      // Under grace threshold, do not bill next increment
      billableMinutes = Math.max(inc, fullIncrements * inc);
    } else {
      billableMinutes = (fullIncrements + 1) * inc;
    }
  }

  // Ensure at least 1 increment for block-rounded plans; pro-rata ("none") tracks exact seconds
  if (plan.rounding !== "none") {
    billableMinutes = Math.max(inc, billableMinutes);
  }

  // 2. Membership Deduction
  const membershipDeductedMinutes = Math.min(billableMinutes, membershipMinutesAvailable);
  const billableMinutesAfterMembership = Math.max(0, billableMinutes - membershipDeductedMinutes);

  // 3. Peak Hour Detection
  let isPeak = false;
  let peakMultiplier = 1;

  if (plan.peakRules && plan.peakRules.enabled) {
    const dayOfWeek = end.getDay();
    const hour = end.getHours();
    const isPeakDay = plan.peakRules.days.includes(dayOfWeek);
    const isPeakHour = hour >= plan.peakRules.startHour && hour < plan.peakRules.endHour;

    if (isPeakDay && isPeakHour) {
      isPeak = true;
      peakMultiplier = plan.peakRules.peakMultiplier || 1.25;
    }
  }

  // 4. Rate computation
  let perMinuteRatePaise = 0;
  if (plan.type === "hourly") {
    perMinuteRatePaise = plan.ratePaise / 60;
  } else if (plan.type === "per_minute") {
    perMinuteRatePaise = plan.ratePaise;
  } else {
    // per_frame or package fixed rate
    perMinuteRatePaise = plan.ratePaise / 60;
  }

  const baseChargePaise = Math.round(billableMinutesAfterMembership * perMinuteRatePaise);
  let subtotalPaise = Math.round(baseChargePaise * peakMultiplier);
  let minChargeApplied = false;

  // If session was played and not 100% covered by membership, apply min charge
  if (billableMinutesAfterMembership > 0 && subtotalPaise < plan.minChargePaise) {
    subtotalPaise = plan.minChargePaise;
    minChargeApplied = true;
  } else if (billableMinutesAfterMembership === 0 && membershipDeductedMinutes > 0) {
    // Completely covered by membership
    subtotalPaise = 0;
    minChargeApplied = false;
  }

  return {
    totalElapsedSeconds: rawSeconds,
    rawMinutes,
    billableMinutes,
    membershipDeductedMinutes,
    billableMinutesAfterMembership,
    baseChargePaise,
    isPeak,
    peakMultiplier,
    subtotalPaise,
    minChargeApplied,
  };
}

export interface MembershipPlanPackage {
  id: string;
  name: string;
  includedHours: number;
  pricePaise: number;
  validityDays: number;
  gameType: string;
}

export const AVAILABLE_MEMBERSHIP_PLANS: MembershipPlanPackage[] = [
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

