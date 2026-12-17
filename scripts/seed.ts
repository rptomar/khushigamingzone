import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import * as schema from "../lib/db/schema";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import dotenv from "dotenv";

// Load .env.local first, fallback to .env
dotenv.config({ path: ".env.local" });
dotenv.config();

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

async function runSeed() {
  console.log("🌱 Starting Ps07 Gaming Arena Master Seed Script...");

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || databaseUrl.includes("localhost") || databaseUrl.includes("postgres:postgres@")) {
    console.log("ℹ️  No remote Neon DATABASE_URL configured. Mock mode active.");
    return;
  }

  const client = neon(databaseUrl);
  const db = drizzle(client, { schema });

  console.log("🔌 Connected to Neon Postgres via HTTP.");

  const adminHash = await bcrypt.hash("admin123", 10);
  const ownerHash = await bcrypt.hash("owner123", 10);
  const managerHash = await bcrypt.hash("manager123", 10);
  const receptionHash = await bcrypt.hash("reception123", 10);
  const kitchenHash = await bcrypt.hash("kitchen123", 10);

  // 1. Reseller HQ
  console.log("Creating Reseller HQ...");
  await db
    .insert(schema.resellers)
    .values({
      id: "reseller-kgz-001",
      name: "Ps07 Gaming Network Reseller",
      email: "reseller@ps07gaming.com",
      phone: "9876543210",
      commissionRate: 20,
      status: "active",
    })
    .onConflictDoNothing();

  // 2. SaaS Plans
  console.log("Creating SaaS Subscription Plans...");
  await db
    .insert(schema.saasPlans)
    .values([
      {
        id: "plan-saas-starter",
        name: "Starter Arena",
        slug: "starter",
        pricePaise: 299900,
        billingCycle: "monthly",
        maxOutlets: 1,
        maxTables: 8,
        features: ["Kiosk OTP", "Reception Board", "UPI QR Billing"],
      },
      {
        id: "plan-saas-pro",
        name: "Professional",
        slug: "professional",
        pricePaise: 499900,
        billingCycle: "monthly",
        maxOutlets: 3,
        maxTables: 20,
        features: ["Anti-Theft Alerts", "WhatsApp PDFs", "Memberships & Wallets"],
      },
      {
        id: "plan-saas-enterprise",
        name: "Enterprise Arena",
        slug: "enterprise",
        pricePaise: 899900,
        billingCycle: "monthly",
        maxOutlets: 10,
        maxTables: 100,
        features: ["Reseller White-Label", "IoT Smart Plugs", "Multi-Branch Analytics"],
      },
    ])
    .onConflictDoNothing();

  // 3. Tenants (Flagship Tenant #1 + Reseller Fleet)
  console.log("Creating Flagship Tenant #1 & Reseller Fleet...");
  await db
    .insert(schema.tenants)
    .values([
      {
        id: "tenant-kgz-001",
        resellerId: "reseller-kgz-001",
        name: "Ps07 Gaming Arena (Flagship Arena)",
        slug: "ps07-gaming-arena",
        upiVpa: "ps07gaming@upi",
        gstin: "07AAACK1234F1Z8",
        gstRate: 18,
        invoicePrefix: "PS07",
        foodEnabled: true,
        kioskPin: "123456",
        kioskPairingVersion: 1,
        planId: "plan-saas-enterprise",
        status: "active",
      },
      {
        id: "tenant-velocity-002",
        resellerId: "reseller-kgz-001",
        name: "Velocity Cue Sports Club",
        slug: "velocity-cue-sports",
        upiVpa: "velocity@upi",
        gstRate: 18,
        invoicePrefix: "VEL",
        planId: "plan-saas-pro",
        status: "active",
      },
      {
        id: "tenant-apex-003",
        resellerId: "reseller-kgz-001",
        name: "Apex Snooker & Pool Lounge",
        slug: "apex-snooker-lounge",
        upiVpa: "apexsnooker@upi",
        gstRate: 18,
        invoicePrefix: "APX",
        planId: "plan-saas-enterprise",
        status: "active",
      },
      {
        id: "tenant-cyberzone-004",
        resellerId: "reseller-kgz-001",
        name: "CyberZone Esports & Arcade",
        slug: "cyberzone-esports",
        upiVpa: "cyberzone@upi",
        gstRate: 18,
        invoicePrefix: "CYB",
        planId: "plan-saas-starter",
        status: "active",
      },
      {
        id: "tenant-royal-005",
        resellerId: "reseller-kgz-001",
        name: "Royal Billiards & Cafe",
        slug: "royal-billiards-cafe",
        upiVpa: "royalbilliards@upi",
        gstRate: 18,
        invoicePrefix: "ROY",
        planId: "plan-saas-pro",
        status: "suspended",
      },
    ])
    .onConflictDoNothing();

  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 86400000);
  await db
    .insert(schema.saasSubscriptions)
    .values([
      {
        id: "sub-tenant-kgz-001",
        tenantId: "tenant-kgz-001",
        planId: "plan-saas-enterprise",
        status: "active",
        currentPeriodStart: now,
        currentPeriodEnd: nextMonth,
      },
      {
        id: "sub-tenant-velocity-002",
        tenantId: "tenant-velocity-002",
        planId: "plan-saas-pro",
        status: "active",
        currentPeriodStart: now,
        currentPeriodEnd: nextMonth,
      },
      {
        id: "sub-tenant-apex-003",
        tenantId: "tenant-apex-003",
        planId: "plan-saas-enterprise",
        status: "active",
        currentPeriodStart: now,
        currentPeriodEnd: nextMonth,
      },
      {
        id: "sub-tenant-cyberzone-004",
        tenantId: "tenant-cyberzone-004",
        planId: "plan-saas-starter",
        status: "active",
        currentPeriodStart: now,
        currentPeriodEnd: nextMonth,
      },
      {
        id: "sub-tenant-royal-005",
        tenantId: "tenant-royal-005",
        planId: "plan-saas-pro",
        status: "past_due",
        currentPeriodStart: now,
        currentPeriodEnd: nextMonth,
      },
    ])
    .onConflictDoNothing();

  // 4. Outlets
  console.log("Creating Outlets...");
  await db
    .insert(schema.outlets)
    .values([
      {
        id: "outlet-kgz-mall-001",
        tenantId: "tenant-kgz-001",
        name: "Nexus Mall Flagship Arena",
        address: "Unit 304, 3rd Floor, Nexus Mall, New Delhi",
        phone: "011-45678900",
        active: true,
      },
      {
        id: "outlet-velocity-001",
        tenantId: "tenant-velocity-002",
        name: "Connaught Place Club",
        address: "Block B, Connaught Place, New Delhi",
        phone: "9811099231",
        active: true,
      },
      {
        id: "outlet-apex-001",
        tenantId: "tenant-apex-003",
        name: "CyberCity Lounge",
        address: "DLF CyberCity, Gurugram",
        phone: "9899012345",
        active: true,
      },
      {
        id: "outlet-cyberzone-001",
        tenantId: "tenant-cyberzone-004",
        name: "Sector 18 Noida Hub",
        address: "Sector 18 Market, Noida",
        phone: "9871144220",
        active: true,
      },
      {
        id: "outlet-royal-001",
        tenantId: "tenant-royal-005",
        name: "Bandra West Club",
        address: "Linking Road, Mumbai",
        phone: "9820055441",
        active: true,
      },
    ])
    .onConflictDoNothing();

  // 5. Staff & Admin Users
  console.log("Creating Staff & Admin Accounts...");
  await db
    .insert(schema.users)
    .values([
      {
        id: "usr-admin-0",
        tenantId: "tenant-kgz-001",
        outletIds: ["outlet-kgz-mall-001"],
        name: "Platform Super Admin",
        email: "superadmin@ps07gaming.com",
        phone: "9876543200",
        passwordHash: adminHash,
        role: "super_admin",
        active: true,
      },
      {
        id: "usr-owner-1",
        tenantId: "tenant-kgz-001",
        outletIds: ["outlet-kgz-mall-001"],
        name: "Ps07 Owner (Vikram)",
        email: "owner@ps07gaming.com",
        phone: "9876543210",
        passwordHash: ownerHash,
        role: "owner",
        active: true,
      },
      {
        id: "usr-manager-1",
        tenantId: "tenant-kgz-001",
        outletIds: ["outlet-kgz-mall-001"],
        name: "Sanjay Manager",
        email: "manager@ps07gaming.com",
        phone: "9876543211",
        passwordHash: managerHash,
        role: "manager",
        active: true,
      },
      {
        id: "usr-staff-1",
        tenantId: "tenant-kgz-001",
        outletIds: ["outlet-kgz-mall-001"],
        name: "Ramesh Receptionist",
        email: "reception@ps07gaming.com",
        phone: "9876543212",
        passwordHash: receptionHash,
        role: "receptionist",
        active: true,
      },
      {
        id: "usr-kitchen-1",
        tenantId: "tenant-kgz-001",
        outletIds: ["outlet-kgz-mall-001"],
        name: "Arjun Kitchen Chef",
        email: "kitchen@ps07gaming.com",
        phone: "9876543213",
        passwordHash: kitchenHash,
        role: "kitchen",
        active: true,
      },
      // Reseller tenant owners (for /platform directory)
      {
        id: "usr-vel-owner",
        tenantId: "tenant-velocity-002",
        outletIds: ["outlet-velocity-001"],
        name: "Velocity Manager",
        email: "manager@velocitycues.com",
        phone: "9811099231",
        passwordHash: ownerHash,
        role: "owner",
        active: true,
      },
      {
        id: "usr-apex-owner",
        tenantId: "tenant-apex-003",
        outletIds: ["outlet-apex-001"],
        name: "Vikram Apex",
        email: "vikram@apexsnooker.com",
        phone: "9899012345",
        passwordHash: ownerHash,
        role: "owner",
        active: true,
      },
      {
        id: "usr-cyb-owner",
        tenantId: "tenant-cyberzone-004",
        outletIds: ["outlet-cyberzone-001"],
        name: "CyberZone Support",
        email: "support@cyberzone.in",
        phone: "9871144220",
        passwordHash: ownerHash,
        role: "owner",
        active: true,
      },
      {
        id: "usr-roy-owner",
        tenantId: "tenant-royal-005",
        outletIds: ["outlet-royal-001"],
        name: "Royal Admin",
        email: "admin@royalbilliards.com",
        phone: "9820055441",
        passwordHash: ownerHash,
        role: "owner",
        active: true,
      },
    ])
    .onConflictDoNothing();

  // 6. Resource Types
  console.log("Creating Game Categories...");
  await db
    .insert(schema.resourceTypes)
    .values([
      { id: "type-snooker", tenantId: "tenant-kgz-001", code: "snooker", name: "Snooker (Full Size)", icon: "CircleDot", color: "#8B5CF6", active: true },
      { id: "type-pool", tenantId: "tenant-kgz-001", code: "pool", name: "8-Ball English Pool", icon: "Disc", color: "#06B6D4", active: true },
      { id: "type-ps5", tenantId: "tenant-kgz-001", code: "ps5", name: "PS5 Pro Lounge Station", icon: "Gamepad2", color: "#3B82F6", active: true },
      { id: "type-table_tennis", tenantId: "tenant-kgz-001", code: "table_tennis", name: "Table Tennis", icon: "Activity", color: "#10B981", active: true },
      { id: "type-carrom", tenantId: "tenant-kgz-001", code: "carrom", name: "Carrom Board", icon: "Square", color: "#F59E0B", active: true },
      { id: "type-arcade", tenantId: "tenant-kgz-001", code: "arcade", name: "Arcade Arena", icon: "Joystick", color: "#EC4899", active: true },
    ])
    .onConflictDoNothing();

  // 7. Pricing Plans (Hourly + Membership Packs)
  console.log("Creating Pricing Plans & VIP Packages...");
  await db
    .insert(schema.pricingPlans)
    .values([
      {
        id: "plan-snooker-standard",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-snooker",
        name: "Snooker Hourly Standard",
        type: "hourly",
        ratePaise: 30000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        peakRules: { enabled: true, peakMultiplier: 1.25, startHour: 18, endHour: 23, days: [5, 6, 0] },
        active: true,
      },
      {
        id: "plan-pool-standard",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-pool",
        name: "English Pool Hourly",
        type: "hourly",
        ratePaise: 20000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        peakRules: { enabled: false, peakMultiplier: 1, startHour: 18, endHour: 23, days: [5, 6, 0] },
        active: true,
      },
      {
        id: "plan-ps5-standard",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-ps5",
        name: "PS5 Pro Lounge Gaming",
        type: "hourly",
        ratePaise: 15000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        peakRules: { enabled: true, peakMultiplier: 1.2, startHour: 17, endHour: 22, days: [5, 6, 0] },
        active: true,
      },
      {
        id: "plan-tt-standard",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-table_tennis",
        name: "Table Tennis Olympic",
        type: "hourly",
        ratePaise: 12000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        peakRules: { enabled: false, peakMultiplier: 1, startHour: 18, endHour: 23, days: [5, 6, 0] },
        active: true,
      },
      {
        id: "plan-carrom-standard",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-carrom",
        name: "Carrom Board Standard",
        type: "hourly",
        ratePaise: 8000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        peakRules: { enabled: false, peakMultiplier: 1, startHour: 18, endHour: 23, days: [5, 6, 0] },
        active: true,
      },
      // Membership Plans
      {
        id: "plan-vip-gold-30",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-snooker",
        name: "VIP Gold Snooker Pass (30 Hours)",
        type: "membership",
        ratePaise: 600000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        active: true,
      },
      {
        id: "plan-pool-pro-20",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-pool",
        name: "8-Ball Pool Master Pass (20 Hours)",
        type: "membership",
        ratePaise: 350000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        active: true,
      },
      {
        id: "plan-ps5-weekend-15",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-ps5",
        name: "PS5 Lounge Gamer Pass (15 Hours)",
        type: "membership",
        ratePaise: 250000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        active: true,
      },
      {
        id: "plan-starter-pack-10",
        tenantId: "tenant-kgz-001",
        resourceTypeId: "type-snooker",
        name: "All-Rounder Starter Pack (10 Hours)",
        type: "membership",
        ratePaise: 180000,
        minChargePaise: 0,
        billingIncrementMin: 1,
        rounding: "none",
        graceMin: 0,
        active: true,
      },
    ])
    .onConflictDoNothing();

  // 8. Resources & Devices
  console.log("Creating Gaming Stations & Pairing Kiosk Devices...");
  const resourcesData = [
    { id: "res-snooker-1", typeId: "type-snooker", name: "Snooker Table 1 (Championship)", rate: 30000, token: "kiosk-snooker-1" },
    { id: "res-snooker-2", typeId: "type-snooker", name: "Snooker Table 2 (Standard)", rate: 30000, token: "kiosk-snooker-2" },
    { id: "res-pool-1", typeId: "type-pool", name: "English Pool Table 1", rate: 20000, token: "kiosk-pool-1" },
    { id: "res-pool-2", typeId: "type-pool", name: "English Pool Table 2", rate: 20000, token: "kiosk-pool-2" },
    { id: "res-pool-3", typeId: "type-pool", name: "American Pool Table 3", rate: 20000, token: "kiosk-pool-3" },
    { id: "res-ps5-1", typeId: "type-ps5", name: "PS5 Pro Lounge 1", rate: 15000, token: "kiosk-ps5-1" },
    { id: "res-ps5-2", typeId: "type-ps5", name: "PS5 Pro Lounge 2", rate: 15000, token: "kiosk-ps5-2" },
    { id: "res-tt-1", typeId: "type-table_tennis", name: "Table Tennis Olympic 1", rate: 12000, token: "kiosk-tt-1" },
  ];

  for (const r of resourcesData) {
    await db
      .insert(schema.resources)
      .values({
        id: r.id,
        tenantId: "tenant-kgz-001",
        outletId: "outlet-kgz-mall-001",
        typeId: r.typeId,
        name: r.name,
        status: "available",
        hourlyRatePaise: r.rate,
        active: true,
      })
      .onConflictDoNothing();

    await db
      .insert(schema.devices)
      .values({
        id: `dev-${r.id}`,
        tenantId: "tenant-kgz-001",
        resourceId: r.id,
        tokenHash: sha256(r.token),
        deviceToken: r.token,
        name: `${r.name} Kiosk Tablet`,
        lastSeenAt: now,
        active: true,
      })
      .onConflictDoNothing();
  }

  // 9. Customers, Wallets & VIP Memberships
  console.log("Creating Customers, Wallets & Memberships...");
  const customersData = [
    { id: "cust-1", phone: "9820012345", name: "Aarav Sharma", spent: 1450000, visits: 24, wallet: 250000 },
    { id: "cust-2", phone: "9811234567", name: "Rohan Verma", spent: 820000, visits: 15, wallet: 120000 },
    { id: "cust-3", phone: "9958112233", name: "Kabir Singhania", spent: 420000, visits: 8, wallet: 50000 },
    { id: "cust-4", phone: "9717889900", name: "Neha Kapoor", spent: 610000, visits: 11, wallet: 180000 },
    { id: "cust-5", phone: "9899445566", name: "Vikrant Malhotra", spent: 1980000, visits: 32, wallet: 420000 },
    { id: "cust-6", phone: "9810778899", name: "Aditya Nair", spent: 280000, visits: 5, wallet: 30000 },
    { id: "cust-7", phone: "9910556677", name: "Siddharth Rao", spent: 540000, visits: 9, wallet: 90000 },
    { id: "cust-8", phone: "9871223344", name: "Karan Johar", spent: 920000, visits: 18, wallet: 150000 },
  ];

  for (const c of customersData) {
    await db
      .insert(schema.customers)
      .values({
        id: c.id,
        tenantId: "tenant-kgz-001",
        phone: c.phone,
        name: c.name,
        totalSpentPaise: c.spent,
        visits: c.visits,
      })
      .onConflictDoNothing();

    await db
      .insert(schema.wallets)
      .values({
        id: `wallet-${c.id}`,
        tenantId: "tenant-kgz-001",
        customerId: c.id,
        balancePaise: c.wallet,
      })
      .onConflictDoNothing();
  }

  await db
    .insert(schema.memberships)
    .values([
      {
        id: "mem-1",
        tenantId: "tenant-kgz-001",
        customerId: "cust-1",
        planId: "plan-vip-gold-30",
        name: "VIP Gold Snooker Pass (30 Hours)",
        vipCode: "PS07-VIP-1001",
        startsAt: new Date(now.getTime() - 12 * 86400000),
        endsAt: new Date(now.getTime() + 18 * 86400000),
        includedMinutes: 1800,
        usedMinutes: 740,
        status: "active",
      },
      {
        id: "mem-2",
        tenantId: "tenant-kgz-001",
        customerId: "cust-5",
        planId: "plan-pool-pro-20",
        name: "8-Ball Pool Master Pass (20 Hours)",
        vipCode: "PS07-VIP-1002",
        startsAt: new Date(now.getTime() - 25 * 86400000),
        endsAt: new Date(now.getTime() + 4 * 86400000), // expiring soon
        includedMinutes: 1200,
        usedMinutes: 980,
        status: "active",
      },
      {
        id: "mem-3",
        tenantId: "tenant-kgz-001",
        customerId: "cust-4",
        planId: "plan-ps5-weekend-15",
        name: "PS5 Lounge Gamer Pass (15 Hours)",
        vipCode: "PS07-VIP-1003",
        startsAt: new Date(now.getTime() - 10 * 86400000),
        endsAt: new Date(now.getTime() + 20 * 86400000),
        includedMinutes: 900,
        usedMinutes: 210,
        status: "active",
      },
    ])
    .onConflictDoNothing();

  // 10. Historical Sessions, Invoices & Payments (Past 7 Days including Today)
  const existingSessions = await db
    .select({ id: schema.sessions.id })
    .from(schema.sessions)
    .limit(1);

  if (existingSessions.length === 0) {
    console.log("Seeding 7 Days of Historical Sessions, Invoices & Payments...");
    let invoiceSeq = 101;

    for (let day = 6; day >= 0; day--) {
      const dayBase = new Date();
      dayBase.setHours(11, 0, 0, 0);
      dayBase.setDate(dayBase.getDate() - day);

      const sessionsCount = day === 0 ? 5 : 4;
      for (let s = 0; s < sessionsCount; s++) {
        const resObj = resourcesData[(day + s) % resourcesData.length];
        const custObj = customersData[(day * 2 + s) % customersData.length];
        const durationMin = 60 + (s % 3) * 30; // 60, 90, or 120 mins
        const startAt = new Date(dayBase.getTime() + s * 95 * 60000);
        const endAt = new Date(startAt.getTime() + durationMin * 60000);
        const subtotalPaise = Math.round((durationMin / 60) * resObj.rate);
        const gstPaise = Math.round(subtotalPaise * 0.18);
        const totalPaise = subtotalPaise + gstPaise;
        const sessionId = `sess-seed-${day}-${s}`;
        const invoiceId = `inv-seed-${day}-${s}`;
        const invoiceNo = `PS07-2026-${invoiceSeq++}`;
        const isCash = s % 2 === 1;

        await db.insert(schema.sessions).values({
          id: sessionId,
          tenantId: "tenant-kgz-001",
          outletId: "outlet-kgz-mall-001",
          resourceId: resObj.id,
          customerId: custObj.id,
          planId: "plan-snooker-standard",
          status: "paid",
          startedAt: startAt,
          endedAt: endAt,
          pausedTotalSec: 0,
          startedBy: s === 2 ? "staff" : "customer",
          staffUserId: s === 2 ? "usr-staff-1" : null,
          amountPaise: subtotalPaise,
          stopRequestedAt: endAt,
          stopConfirmedAt: endAt,
          notes: s === 2 ? "Walk-in guest billed at reception" : "Customer OTP self-start",
          createdAt: startAt,
        });

        await db.insert(schema.sessionEvents).values([
          {
            id: `ev-start-${day}-${s}`,
            tenantId: "tenant-kgz-001",
            sessionId,
            eventType: "start",
            actorRole: s === 2 ? "receptionist" : "customer",
            actorId: s === 2 ? "usr-staff-1" : custObj.id,
            actorName: s === 2 ? "Ramesh Receptionist" : custObj.name,
            reason: s === 2 ? "Walk-in manual start" : "Kiosk OTP verified",
            createdAt: startAt,
          },
          {
            id: `ev-stop-${day}-${s}`,
            tenantId: "tenant-kgz-001",
            sessionId,
            eventType: "stop_confirmed",
            actorRole: "receptionist",
            actorId: "usr-staff-1",
            actorName: "Ramesh Receptionist",
            reason: "Session ended & billed",
            createdAt: endAt,
          },
        ]);

        await db.insert(schema.invoices).values({
          id: invoiceId,
          tenantId: "tenant-kgz-001",
          outletId: "outlet-kgz-mall-001",
          sessionId,
          customerId: custObj.id,
          invoiceNo,
          subtotalPaise,
          gstRate: 18,
          gstPaise,
          discountPaise: 0,
          totalPaise,
          status: "paid",
          pdfUrl: `/api/invoices/${invoiceId}/pdf`,
          issuedAt: endAt,
          paidAt: new Date(endAt.getTime() + 60000),
          createdAt: endAt,
        });

        await db.insert(schema.payments).values({
          id: `pay-seed-${day}-${s}`,
          tenantId: "tenant-kgz-001",
          invoiceId,
          method: isCash ? "cash" : "upi",
          amountPaise: totalPaise,
          status: "completed",
          providerRef: isCash ? `CASH-REG-${invoiceSeq}` : `UPI-RZP-${100000 + invoiceSeq}`,
          receivedBy: isCash ? "Ramesh Receptionist" : "razorpay_webhook",
          notes: isCash ? "Cash collected at front desk" : "Verified UPI QR settlement",
          createdAt: new Date(endAt.getTime() + 60000),
        });
      }
    }
  }

  // 11. Anti-Theft Alerts & Audit Log
  console.log("Creating Initial Anti-Theft Alerts & Audit Ledger...");
  await db
    .insert(schema.alerts)
    .values([
      {
        id: "alert-seed-1",
        tenantId: "tenant-kgz-001",
        outletId: "outlet-kgz-mall-001",
        resourceId: "res-snooker-2",
        type: "long_running",
        severity: "warning",
        message: "Snooker Table 2 session ran past 3.5 hours continuously — verify shift handoff",
        resolved: false,
        createdAt: new Date(now.getTime() - 45 * 60000),
      },
      {
        id: "alert-seed-2",
        tenantId: "tenant-kgz-001",
        outletId: "outlet-kgz-mall-001",
        resourceId: "res-ps5-2",
        type: "unmetered_power_draw",
        severity: "critical",
        message: "Smart sensor detected 210W power draw on PS5 Pro Lounge 2 with NO active session logged!",
        payload: { powerWatts: 210, resourceName: "PS5 Pro Lounge 2" },
        resolved: false,
        createdAt: new Date(now.getTime() - 20 * 60000),
      },
      {
        id: "alert-seed-3",
        tenantId: "tenant-kgz-001",
        outletId: "outlet-kgz-mall-001",
        resourceId: "res-pool-1",
        type: "manual_start_spike",
        severity: "info",
        message: "Staff manually started walk-in session without kiosk OTP verification (Reason: VIP Walk-in)",
        resolved: true,
        resolvedBy: "Ps07 Owner (Vikram)",
        resolvedAt: new Date(now.getTime() - 15 * 60000),
        createdAt: new Date(now.getTime() - 120 * 60000),
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(schema.auditLog)
    .values([
      {
        id: "audit-seed-1",
        tenantId: "tenant-kgz-001",
        actorId: "usr-owner-1",
        actorName: "Ps07 Owner (Vikram)",
        actorRole: "owner",
        action: "system_initialized",
        entity: "tenant",
        entityId: "tenant-kgz-001",
        reason: "Neon PostgreSQL production database seeded for Ps07 Gaming Arena",
        createdAt: now,
      },
    ])
    .onConflictDoNothing();

  console.log("Creating Lounge Cafe Food Menu...");
  await db
    .insert(schema.foodItems)
    .values([
      {
        id: "food-item-1",
        tenantId: "tenant-kgz-001",
        name: "Red Bull Energy Drink (250ml)",
        category: "Beverages",
        pricePaise: 14000,
        gstRate: 18,
        isVeg: true,
        inStock: true,
        prepMinutes: 2,
        description: "Chilled sugar-free or classic energy can served with ice",
      },
      {
        id: "food-item-2",
        tenantId: "tenant-kgz-001",
        name: "Classic Cold Coffee",
        category: "Beverages",
        pricePaise: 12000,
        gstRate: 5,
        isVeg: true,
        inStock: true,
        prepMinutes: 5,
        description: "Creamy house-brewed iced coffee topped with cocoa",
      },
      {
        id: "food-item-3",
        tenantId: "tenant-kgz-001",
        name: "Peri-Peri Loaded Fries",
        category: "Snacks",
        pricePaise: 16000,
        gstRate: 5,
        isVeg: true,
        inStock: true,
        prepMinutes: 8,
        description: "Crispy golden fries tossed in smoky peri-peri spice + cheese dip",
      },
      {
        id: "food-item-4",
        tenantId: "tenant-kgz-001",
        name: "Double Cheese Club Sandwich",
        category: "Snacks",
        pricePaise: 21000,
        gstRate: 5,
        isVeg: true,
        inStock: true,
        prepMinutes: 10,
        description: "Triple-layered grilled veg club with cheddar & herb mayo",
      },
      {
        id: "food-item-5",
        tenantId: "tenant-kgz-001",
        name: "Chicken Crispy Burger",
        category: "Meals",
        pricePaise: 24000,
        gstRate: 5,
        isVeg: false,
        inStock: true,
        prepMinutes: 12,
        description: "Juicy crunchy fillet with jalapeno slaw in brioche bun",
      },
      {
        id: "food-item-6",
        tenantId: "tenant-kgz-001",
        name: "Paneer Tikka Pizza (8-inch)",
        category: "Meals",
        pricePaise: 29000,
        gstRate: 5,
        isVeg: true,
        inStock: true,
        prepMinutes: 14,
        description: "Thin-crust stone-baked pizza with smoky paneer & mozzarella",
      },
      {
        id: "food-item-7",
        tenantId: "tenant-kgz-001",
        name: "Mint Mojito Pitcher",
        category: "Beverages",
        pricePaise: 18000,
        gstRate: 5,
        isVeg: true,
        inStock: true,
        prepMinutes: 4,
        description: "Fresh crushed mint, lime & sparkling fizz — table share size",
      },
      {
        id: "food-item-8",
        tenantId: "tenant-kgz-001",
        name: "Snooker Duo Combo (2 Cokes + Nachos)",
        category: "Combos",
        pricePaise: 26000,
        gstRate: 12,
        isVeg: true,
        inStock: true,
        prepMinutes: 6,
        description: "Loaded salsa nachos paired with two chilled cola cans",
      },
    ])
    .onConflictDoNothing();

  console.log("✅ Neon Postgres Master Seed complete!");
}

runSeed().catch((err) => {
  console.error("❌ Seed failed:", err);
  process.exit(1);
});
