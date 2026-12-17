import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getScopedDb, resolveAuthorizedKioskDevice } from "@/lib/db/scoped";
import { buildUnpairedKioskResponse } from "@/lib/auth/kiosk";

const kioskFoodOrderSchema = z.object({
  sessionId: z.string().nullable().optional(),
  customerId: z.string().nullable().optional(),
  customerPhone: z.string().max(20).nullable().optional(),
  vipCode: z.string().max(40).nullable().optional(),
  notes: z.string().max(200).optional(),
  items: z
    .array(
      z.object({
        foodItemId: z.string().min(1),
        qty: z.number().int().min(1).max(20),
      })
    )
    .min(1, "Select at least one food item"),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const authCheck = await resolveAuthorizedKioskDevice(deviceToken);
    if (authCheck.status === "not_found") {
      return NextResponse.json(
        { error: "Kiosk device token is invalid or revoked" },
        { status: 404 }
      );
    }
    if (authCheck.status === "unpaired") {
      return buildUnpairedKioskResponse();
    }
    const device = authCheck.device;

    const body = await req.json();
    const parsed = kioskFoodOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid food order" },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(device.tenantId);
    const activeSession = await scoped.getActiveSessionForResource(device.resourceId);

    const order = await scoped.createFoodOrder({
      resourceId: device.resourceId,
      sessionId: parsed.data.sessionId || activeSession?.id || null,
      customerId: parsed.data.customerId || activeSession?.customerId || null,
      customerPhone: parsed.data.customerPhone || null,
      vipCode: parsed.data.vipCode || null,
      items: parsed.data.items,
      notes: parsed.data.notes,
      placedBy: "kiosk",
    });

    return NextResponse.json(
      {
        order,
        message: `Order ${order.kotNo} sent to Kitchen!`,
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to place food order" },
      { status: 400 }
    );
  }
}
