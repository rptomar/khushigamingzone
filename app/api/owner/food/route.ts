import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthSession } from "@/lib/auth/session";
import { getScopedDb } from "@/lib/db/scoped";

const createFoodSchema = z.object({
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

const patchFoodSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(120).optional(),
  category: z.string().min(2).max(60).optional(),
  pricePaise: z.number().int().min(100).max(5000000).optional(),
  gstRate: z.number().int().min(0).max(28).optional(),
  isVeg: z.boolean().optional(),
  inStock: z.boolean().optional(),
  prepMinutes: z.number().int().min(1).max(120).optional(),
  imageUrl: z.string().max(1_000_000).nullable().optional(),
  description: z.string().max(300).nullable().optional(),
});

export async function GET() {
  try {
    const auth = await requireAuthSession("view:owner_dashboard");
    if (auth.errorResponse) return auth.errorResponse;

    const scoped = getScopedDb(auth.tenantId);
    const [tenant, items, orders] = await Promise.all([
      scoped.getTenant(),
      scoped.getFoodMenu(false),
      scoped.getFoodOrders({ limit: 40 }),
    ]);

    return NextResponse.json({
      foodEnabled: Boolean(tenant?.foodEnabled),
      items,
      recentOrders: orders,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load cafe menu" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:food_menu");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = createFoodSchema.safeParse(body);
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
      { error: err.message || "Failed to create food item" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:food_menu");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = patchFoodSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(auth.tenantId);
    const { id, ...patch } = parsed.data;
    const updated = await scoped.updateFoodItem(id, patch);
    if (!updated) {
      return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
    }
    return NextResponse.json({ item: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update food item" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:food_menu");
    if (auth.errorResponse) return auth.errorResponse;

    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing menu item id" }, { status: 400 });
    }

    const scoped = getScopedDb(auth.tenantId);
    const res = await scoped.deleteFoodItem(id);
    if (!res.deleted && !res.deactivated) {
      return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...res });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete food item" },
      { status: 500 }
    );
  }
}
