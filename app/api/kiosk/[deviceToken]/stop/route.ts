import { NextResponse } from "next/server";
import { getScopedDb, resolveDeviceByToken } from "@/lib/db/scoped";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const device = await resolveDeviceByToken(deviceToken);
    if (!device) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    const scoped = getScopedDb(device.tenantId);
    const resource = await scoped.getResourceById(device.resourceId);

    if (!resource || !resource.currentSessionId) {
      return NextResponse.json({ error: "No active session on this device" }, { status: 400 });
    }

    const session = await scoped.requestStopSession(
      resource.currentSessionId,
      "Customer pressed End Session on tablet kiosk"
    );

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to request session stop" }, { status: 500 });
  }
}
