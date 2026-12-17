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
    const tier = (searchParams.get("tier") || "all").toLowerCase(); // all | vip | normal
    const activity = (searchParams.get("filter") || "all").toLowerCase(); // all | wallet | frequent | high_spender | active_pass
    const game = (searchParams.get("game") || "all").toLowerCase();
    const sortBy = (searchParams.get("sort") || "spent").toLowerCase(); // spent | visits | recent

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

    const allEnriched = customerRows.map((c) => {
      const mem = membershipMap.get(c.id);
      const walletBalancePaise = walletMap.get(c.id) ?? 0;
      const isVip = !!mem || c.totalSpentPaise > 300000;

      const custGames = gameCountsByCust.get(c.id);
      let preferredGameCode = "snooker";
      let preferredGame = "Snooker";
      if (custGames) {
        const topCode = Object.entries(custGames).sort((a, b) => b[1] - a[1])[0]?.[0];
        if (topCode) {
          preferredGameCode = topCode;
          preferredGame = GAME_LABELS[topCode] || topCode;
        }
      }

      return {
        ...c,
        createdAt: c.createdAt.toISOString(),
        walletBalancePaise,
        isVip,
        preferredGameCode,
        preferredGame,
        membership: mem
          ? {
              id: mem.id,
              vipCode: mem.vipCode || null,
              name: mem.name,
              remainingMinutes: Math.max(0, mem.includedMinutes - mem.usedMinutes),
              endsAt: mem.endsAt.toISOString(),
            }
          : null,
      };
    });

    const summary = {
      totalCount: allEnriched.length,
      vipCount: allEnriched.filter((c) => c.isVip).length,
      normalCount: allEnriched.filter((c) => !c.isVip).length,
      totalLtvPaise: allEnriched.reduce((sum, c) => sum + c.totalSpentPaise, 0),
      totalWalletPaise: allEnriched.reduce((sum, c) => sum + (c.walletBalancePaise || 0), 0),
    };

    let filtered = allEnriched;
    if (query) {
      filtered = filtered.filter(
        (c) =>
          c.phone.toLowerCase().includes(query) ||
          c.name.toLowerCase().includes(query) ||
          (c.email && c.email.toLowerCase().includes(query)) ||
          (c.membership?.vipCode && c.membership.vipCode.toLowerCase().includes(query))
      );
    }

    if (tier === "vip") {
      filtered = filtered.filter((c) => c.isVip);
    } else if (tier === "normal") {
      filtered = filtered.filter((c) => !c.isVip);
    }

    if (activity === "wallet") {
      filtered = filtered.filter((c) => (c.walletBalancePaise || 0) > 0);
    } else if (activity === "frequent") {
      filtered = filtered.filter((c) => c.visits >= 5);
    } else if (activity === "high_spender") {
      filtered = filtered.filter((c) => c.totalSpentPaise >= 500000);
    } else if (activity === "active_pass") {
      filtered = filtered.filter((c) => Boolean(c.membership));
    }

    if (game !== "all") {
      filtered = filtered.filter((c) => c.preferredGameCode === game);
    }

    if (sortBy === "visits") {
      filtered = [...filtered].sort((a, b) => b.visits - a.visits);
    } else if (sortBy === "recent") {
      filtered = [...filtered].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    } else {
      filtered = [...filtered].sort((a, b) => b.totalSpentPaise - a.totalSpentPaise);
    }

    return NextResponse.json({ customers: filtered, summary });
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
