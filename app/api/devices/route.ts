import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, auditLog, devices } from "@/lib/db";
import { getScopedDb, hashDeviceToken } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";

export async function GET() {
  const auth = await requireAuthSession("manage:devices");
  if (auth.errorResponse) return auth.errorResponse;

  const scoped = getScopedDb(auth.tenantId);
  const resourceList = await scoped.getResources();

  const deviceRows = await db
    .select()
    .from(devices)
    .where(eq(devices.tenantId, auth.tenantId));
  const lastSeenMap = new Map(deviceRows.map((d) => [d.resourceId, d.lastSeenAt]));

  const deviceList = resourceList.map((r) => ({
    resourceId: r.id,
    resourceName: r.name,
    typeCode: r.typeCode,
    status: r.status,
    deviceToken: r.deviceToken,
    kioskUrl: `/kiosk/${r.deviceToken}`,
    lastSeenAt: lastSeenMap.get(r.id)?.toISOString() || new Date().toISOString(),
    active: r.active,
  }));

  return NextResponse.json({ devices: deviceList });
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("manage:devices");
    if (auth.errorResponse) return auth.errorResponse;

    const { resourceId } = await req.json();
    const scoped = getScopedDb(auth.tenantId);
    const resource = await scoped.getResourceById(resourceId);

    if (!resource) {
      return NextResponse.json({ error: "Resource not found" }, { status: 404 });
    }

    // Regenerate device token (revoking previous hashed token)
    const newToken = `kiosk-${resource.typeCode}-${Math.floor(100000 + Math.random() * 900000)}`;
    const newHash = hashDeviceToken(newToken);

    await db
      .update(devices)
      .set({
        tokenHash: newHash,
        deviceToken: newToken,
        lastSeenAt: new Date(),
      })
      .where(and(eq(devices.tenantId, auth.tenantId), eq(devices.resourceId, resource.id)));

    await db.insert(auditLog).values({
      tenantId: auth.tenantId,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "regenerate_device_token",
      entity: "device",
      entityId: resource.id,
      reason: `Rotated kiosk device token for ${resource.name}`,
    });

    return NextResponse.json({
      success: true,
      resourceId: resource.id,
      deviceToken: newToken,
      kioskUrl: `/kiosk/${newToken}`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update device token" },
      { status: 500 }
    );
  }
}
