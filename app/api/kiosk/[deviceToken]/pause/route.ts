import { NextResponse } from "next/server";
import { getScopedDb, resolveAuthorizedKioskDevice } from "@/lib/db/scoped";
import { buildUnpairedKioskResponse } from "@/lib/auth/kiosk";

export async function POST(
  _req: Request,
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
      return NextResponse.json({ error: "No active session on this device" }, { status: 400 });
    }

    const session = await scoped.togglePauseSession(resource.currentSessionId);

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to toggle pause" }, { status: 500 });
  }
}
