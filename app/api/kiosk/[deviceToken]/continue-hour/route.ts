import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getScopedDb, resolveAuthorizedKioskDevice } from "@/lib/db/scoped";
import { buildUnpairedKioskResponse } from "@/lib/auth/kiosk";

const bodySchema = z.object({
  hourNumber: z.number().int().min(1).max(24).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const authCheck = await resolveAuthorizedKioskDevice(deviceToken);
    if (authCheck.status === "not_found") {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }
    if (authCheck.status === "unpaired") {
      return buildUnpairedKioskResponse();
    }
    const device = authCheck.device;
    const scoped = getScopedDb(device.tenantId);
    const resource = await scoped.getResourceById(device.resourceId);

    if (!resource || !resource.currentSessionId) {
      return NextResponse.json({ error: "No active session on this table" }, { status: 400 });
    }

    const raw = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(raw);

    const session = await scoped.acknowledgeSessionHour({
      sessionId: resource.currentSessionId,
      hourNumber: parsed.success ? parsed.data.hourNumber : undefined,
      actorRole: "customer",
    });

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to confirm hour continuation" },
      { status: 500 }
    );
  }
}
