import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthSession } from "@/lib/auth/session";
import { getScopedDb } from "@/lib/db/scoped";

const createMenuSchema = z.object({
  name: z.string().min(2).max(120),
  category: z.string().min(2).max(60).default("Snacks"),
  pricePaise: z.number().int().min(100).max(5000000),
  gstRate: z.number().int().min(0).max(28).default(5),
  isVeg: z.boolean().default(true),
  inStock: z.boolean().default(true),
  prepMinutes: z.number().int().min(1).max(120).default(8),
  imageUrl: z.string().max(1_000_000).optional().nullable(),
  description: z.string().max(300).optional(),
});

const kitchenPatchSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("order_status"),
    orderId: z.string().min(1),
    status: z.enum(["preparing", "ready", "delivered", "cancelled"]),
    reason: z.string().max(250).optional(),
  }),
  z.object({
    type: z.literal("item_stock"),
    itemId: z.string().min(1),
    inStock: z.boolean(),
  }),
  z.object({
    type: z.literal("item_update"),
    itemId: z.string().min(1),
    name: z.string().min(2).max(120).optional(),
    category: z.string().min(2).max(60).optional(),
    pricePaise: z.number().int().min(100).max(5000000).optional(),
    gstRate: z.number().int().min(0).max(28).optional(),
    isVeg: z.boolean().optional(),
    inStock: z.boolean().optional(),
    prepMinutes: z.number().int().min(1).max(120).optional(),
    imageUrl: z.string().max(1_000_000).nullable().optional(),
    description: z.string().max(300).nullable().optional(),
  }),
]);

export async function GET() {
  try {
    const auth = await requireAuthSession("manage:kitchen");
    if (auth.errorResponse) return auth.errorResponse;

    const scoped = getScopedDb(auth.tenantId);
    const [tenant, orders, menu] = await Promise.all([
      scoped.getTenant(),
      scoped.getFoodOrders({ limit: 100 }),
      scoped.getFoodMenu(false),
    ]);

    const now = new Date();
    const startOfDayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const summary = {
      placed: orders.filter((o) => o.status === "placed").length,
      preparing: orders.filter((o) => o.status === "preparing").length,
      ready: orders.filter((o) => o.status === "ready").length,
      deliveredToday: orders.filter(
        (o) => o.status === "delivered" && new Date(o.updatedAt).getTime() >= startOfDayMs
      ).length,
    };

    return NextResponse.json({
      serverTimeMs: now.getTime(),
      tenant: tenant
        ? {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            logoUrl: tenant.logoUrl,
            brandColor: tenant.brandColor,
          }
        : null,
      foodEnabled: Boolean(tenant?.foodEnabled),
      orders,
      menu,
      summary,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load kitchen queue" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:kitchen");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = kitchenPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid kitchen action" },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(auth.tenantId);
    if (parsed.data.type === "item_stock") {
      const updated = await scoped.updateFoodItem(parsed.data.itemId, {
        inStock: parsed.data.inStock,
      });
      if (!updated) {
        return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    if (parsed.data.type === "item_update") {
      const { itemId, type: _t, ...patch } = parsed.data;
      void _t;
      const updated = await scoped.updateFoodItem(itemId, patch);
      if (!updated) {
        return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    const updatedOrder = await scoped.updateFoodOrderStatus({
      orderId: parsed.data.orderId,
      status: parsed.data.status,
      reason: parsed.data.reason,
      actor: {
        id: auth.session.userId,
        name: auth.session.name,
        role: auth.session.role,
      },
    });

    return NextResponse.json({ order: updatedOrder });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Kitchen update failed" },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:food_menu");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = createMenuSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid menu item input" },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(auth.tenantId);
    const created = await scoped.createFoodItem(parsed.data);
    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to create menu item" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:food_menu");
    if (auth.errorResponse) return auth.errorResponse;

    const itemId = req.nextUrl.searchParams.get("itemId");
    if (!itemId) {
      return NextResponse.json({ error: "Missing menu item id" }, { status: 400 });
    }

    const scoped = getScopedDb(auth.tenantId);
    const result = await scoped.deleteFoodItem(itemId);
    if (!result.deleted && !result.deactivated) {
      return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete menu item" },
      { status: 500 }
    );
  }
}
