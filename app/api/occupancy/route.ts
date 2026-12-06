import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, alerts, auditLog } from "@/lib/db";
import { getScopedDb, resolveDeviceByToken } from "@/lib/db/scoped";
import { getAuthSession, DEFAULT_TENANT_ID } from "@/lib/auth/session";
import { env } from "@/lib/validation/env";
import { z } from "zod";

export const runtime = "nodejs";

const occupancySchema = z.object({
  resourceId: z.string().optional(),
  tableName: z.string().optional(),
  deviceToken: z.string().optional(),
  powerWatts: z.number().min(0),
  deviceIp: z.string().optional(),
  plugId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const secret = authHeader?.replace("Bearer ", "");
    const session = await getAuthSession();

    const body = await req.json();
    const parsed = occupancySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid sensor payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { resourceId, tableName, deviceToken, powerWatts } = parsed.data;

    let tenantId = session?.tenantId || DEFAULT_TENANT_ID;
    let targetResourceId = resourceId;

    if (deviceToken) {
      const dev = await resolveDeviceByToken(deviceToken);
      if (dev) {
        tenantId = dev.tenantId;
        targetResourceId = dev.resourceId;
      }
    } else if (!session && secret !== env.CRON_SECRET && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Unauthorized occupancy webhook" }, { status: 401 });
    }

    const scoped = getScopedDb(tenantId);
    const allResources = await scoped.getResources();
    const resource = allResources.find(
      (r) =>
        (targetResourceId && r.id === targetResourceId) ||
        (tableName && r.name.toLowerCase().includes(tableName.toLowerCase()))
    );

    if (!resource) {
      return NextResponse.json(
        { error: "Target gaming resource not found for sensor" },
        { status: 404 }
      );
    }

    const isDrawingPower = powerWatts > 25;
    const hasNoSession = resource.status === "available" || !resource.currentSessionId;

    if (isDrawingPower && hasNoSession) {
      const tenMinsAgo = new Date(Date.now() - 10 * 60000);
      const existing = await db
        .select({ id: alerts.id })
        .from(alerts)
        .where(
          and(
            eq(alerts.tenantId, tenantId),
            eq(alerts.resourceId, resource.id),
            eq(alerts.type, "unmetered_power_draw"),
            eq(alerts.resolved, false),
            gte(alerts.createdAt, tenMinsAgo)
          )
        )
        .orderBy(desc(alerts.createdAt))
        .limit(1);

      const alertMessage = `CRITICAL ANOMALY: ${resource.name} is drawing ${powerWatts.toFixed(0)}W of power, but NO active kiosk session is registered! Staff or customer suspected of playing unmetered.`;

      if (existing.length === 0) {
        const now = new Date();
        await db.insert(alerts).values({
          tenantId,
          outletId: resource.outletId,
          resourceId: resource.id,
          type: "unmetered_power_draw",
          severity: "critical",
          message: alertMessage,
          payload: { powerWatts, resourceName: resource.name, plugId: parsed.data.plugId },
          resolved: false,
          createdAt: now,
        });

        await db.insert(auditLog).values({
          tenantId,
          actorId: "smart_plug_sensor",
          actorName: "IoT Power Sensor",
          actorRole: "system",
          action: "power_anomaly_detected",
          entity: "resource",
          entityId: resource.id,
          reason: alertMessage,
          createdAt: now,
        });
      }

      return NextResponse.json({
        status: "anomaly_flagged",
        alertCreated: existing.length === 0,
        resourceId: resource.id,
        powerWatts,
        warning: "Unmetered power consumption logged",
      });
    }

    return NextResponse.json({
      status: "normal",
      resourceId: resource.id,
      powerWatts,
      tableStatus: resource.status,
    });
  } catch (error: any) {
    console.error("Occupancy sensor error:", error);
    return NextResponse.json(
      { error: "Occupancy sensor processing error", details: error.message },
      { status: 500 }
    );
  }
}
