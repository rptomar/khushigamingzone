import { NextResponse } from "next/server";
import { getScopedDb, resolveAuthorizedKioskDevice } from "@/lib/db/scoped";
import { buildUnpairedKioskResponse } from "@/lib/auth/kiosk";
import { z } from "zod";

const startSessionSchema = z
  .object({
    phone: z.string().optional(),
    vipCode: z.string().optional(),
    customerName: z.string().optional(),
    planId: z.string().optional(),
    planName: z.string().optional(),
  })
  .refine((d) => Boolean((d.phone && d.phone.replace(/\D/g, "").length >= 10) || d.vipCode?.trim()), {
    message: "Provide either a valid 10-digit mobile number or a VIP Unique ID",
  });

export async function POST(
  req: Request,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const body = await req.json();
    const parsed = startSessionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid start parameters" },
        { status: 400 }
      );
    }

    const authCheck = await resolveAuthorizedKioskDevice(deviceToken);
    if (authCheck.status === "not_found") {
      return NextResponse.json({ error: "Resource not found for device token" }, { status: 404 });
    }
    if (authCheck.status === "unpaired") {
      return buildUnpairedKioskResponse();
    }
    const device = authCheck.device;

    const scoped = getScopedDb(device.tenantId);

    const session = await scoped.startSession({
      resourceId: device.resourceId,
      customerPhone: parsed.data.phone,
      vipCode: parsed.data.vipCode,
      customerName: parsed.data.customerName,
      planId: parsed.data.planId,
      planName: parsed.data.planName,
      startedBy: "customer",
    });

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    const msg = err?.message || "Failed to start session";
    const isConflict =
      msg.includes("no longer available") ||
      msg.includes("currently");
    const isBadRequest =
      msg.includes("VIP") ||
      msg.includes("mobile");
    return NextResponse.json(
      { error: msg },
      { status: isConflict ? 409 : isBadRequest ? 400 : 500 }
    );
  }
}
