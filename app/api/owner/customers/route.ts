import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  auditLog,
  customers,
  memberships,
  resources,
  resourceTypes,
  sessions,
  wallets,
  walletTransactions,
} from "@/lib/db";
import { requireAuthSession } from "@/lib/auth/session";
import { formatPaise } from "@/lib/utils";

export const runtime = "nodejs";

const GAME_LABELS: Record<string, string> = {
  snooker: "Snooker",
  pool: "8-Ball Pool",
  ps5: "PS5 Lounge",
  table_tennis: "Table Tennis",
  carrom: "Carrom",
  arcade: "Arcade",
};

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthSession("view:reports");
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(req.url);
    const query = (searchParams.get("q") || "").toLowerCase().trim();

    const [customerRows, walletRows, membershipRows, sessionRows] = await Promise.all([
      db
        .select()
        .from(customers)
        .where(eq(customers.tenantId, auth.tenantId))
        .orderBy(desc(customers.totalSpentPaise)),
      db.select().from(wallets).where(eq(wallets.tenantId, auth.tenantId)),
      db
        .select()
        .from(memberships)
        .where(and(eq(memberships.tenantId, auth.tenantId), eq(memberships.status, "active"))),
      db
        .select({
          customerId: sessions.customerId,
          typeCode: resourceTypes.code,
        })
        .from(sessions)
        .leftJoin(resources, eq(sessions.resourceId, resources.id))
        .leftJoin(resourceTypes, eq(resources.typeId, resourceTypes.id))
        .where(eq(sessions.tenantId, auth.tenantId)),
    ]);

    const walletMap = new Map(walletRows.map((w) => [w.customerId, w.balancePaise]));
    const membershipMap = new Map(membershipRows.map((m) => [m.customerId, m]));

    // Compute each customer's actual most-played game category
    const gameCountsByCust = new Map<string, Record<string, number>>();
    for (const s of sessionRows) {
      if (!s.customerId || !s.typeCode) continue;
      const counts = gameCountsByCust.get(s.customerId) || {};
      counts[s.typeCode] = (counts[s.typeCode] || 0) + 1;
      gameCountsByCust.set(s.customerId, counts);
    }

    let filtered = customerRows;
    if (query) {
      filtered = customerRows.filter(
        (c) =>
          c.phone.toLowerCase().includes(query) ||
          c.name.toLowerCase().includes(query) ||
          (c.email && c.email.toLowerCase().includes(query))
      );
    }

    const enriched = filtered.map((c) => {
      const mem = membershipMap.get(c.id);
      const walletBalancePaise = walletMap.get(c.id) ?? 0;
      const isVip = !!mem || c.totalSpentPaise > 300000;

      const custGames = gameCountsByCust.get(c.id);
      let preferredGame = "Snooker";
      if (custGames) {
        const topCode = Object.entries(custGames).sort((a, b) => b[1] - a[1])[0]?.[0];
        if (topCode) preferredGame = GAME_LABELS[topCode] || topCode;
      }

      return {
        ...c,
        createdAt: c.createdAt.toISOString(),
        walletBalancePaise,
        isVip,
        preferredGame,
        membership: mem
          ? {
              id: mem.id,
              name: mem.name,
              remainingMinutes: Math.max(0, mem.includedMinutes - mem.usedMinutes),
              endsAt: mem.endsAt.toISOString(),
            }
          : null,
      };
    });

    return NextResponse.json({ customers: enriched });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { customerId, topUpPaise, notes } = body;

    if (!customerId || !topUpPaise || topUpPaise <= 0) {
      return NextResponse.json(
        { error: "Valid customerId and positive topUpPaise required" },
        { status: 400 }
      );
    }

    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, auth.tenantId), eq(customers.id, customerId)))
      .limit(1);

    if (!customer) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }

    const now = new Date();
    let [wallet] = await db
      .select()
      .from(wallets)
      .where(and(eq(wallets.tenantId, auth.tenantId), eq(wallets.customerId, customer.id)))
      .limit(1);

    if (!wallet) {
      const [inserted] = await db
        .insert(wallets)
        .values({
          tenantId: auth.tenantId,
          customerId: customer.id,
          balancePaise: topUpPaise,
          updatedAt: now,
        })
        .returning();
      wallet = inserted;
    } else {
      const [updated] = await db
        .update(wallets)
        .set({
          balancePaise: wallet.balancePaise + topUpPaise,
          updatedAt: now,
        })
        .where(eq(wallets.id, wallet.id))
        .returning();
      wallet = updated;
    }

    await db.insert(walletTransactions).values({
      tenantId: auth.tenantId,
      walletId: wallet.id,
      amountPaise: topUpPaise,
      type: "credit",
      description: notes || "Counter prepaid recharge",
      referenceId: auth.session.userId,
      createdAt: now,
    });

    await db.insert(auditLog).values({
      tenantId: auth.tenantId,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "wallet_topup",
      entity: "customer",
      entityId: customer.id,
      reason: `Prepaid wallet topped up with ${formatPaise(topUpPaise)}. Notes: ${notes || "Counter Cash Topup"}`,
      createdAt: now,
    });

    return NextResponse.json({
      success: true,
      customer: {
        ...customer,
        walletBalancePaise: wallet.balancePaise,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
