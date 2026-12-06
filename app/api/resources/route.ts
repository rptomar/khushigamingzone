import { NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { db, auditLog, devices, outlets, resources, resourceTypes } from "@/lib/db";
import { getScopedDb, hashDeviceToken } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { z } from "zod";

const createResourceSchema = z.object({
  name: z.string().min(2),
  typeCode: z.enum(["snooker", "pool", "ps5", "table_tennis", "carrom", "arcade", "other"]),
  hourlyRatePaise: z.number().int().positive(),
  outletId: z.string().optional(),
  deviceToken: z.string().optional(),
});

export async function GET() {
  const auth = await requireAuthSession("view:live_board");
  if (auth.errorResponse) return auth.errorResponse;

  const scoped = getScopedDb(auth.tenantId);
  const resourceList = await scoped.getResources();

  return NextResponse.json({ resources: resourceList });
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("manage:outlets");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = createResourceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid resource parameters", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { name, typeCode, hourlyRatePaise } = parsed.data;
    const tenantId = auth.tenantId;

    // Resolve outletId belonging to tenant
    let outletId = parsed.data.outletId;
    if (!outletId) {
      const [outlet] = await db
        .select({ id: outlets.id })
        .from(outlets)
        .where(eq(outlets.tenantId, tenantId))
        .limit(1);
      if (!outlet) {
        return NextResponse.json({ error: "No active outlet found for tenant" }, { status: 400 });
      }
      outletId = outlet.id;
    }

    // Resolve or create resourceType for this tenant
    let [resType] = await db
      .select()
      .from(resourceTypes)
      .where(and(eq(resourceTypes.tenantId, tenantId), eq(resourceTypes.code, typeCode)))
      .limit(1);

    if (!resType) {
      const typeId = `type-${typeCode}-${crypto.randomUUID().slice(0, 6)}`;
      const [insertedType] = await db
        .insert(resourceTypes)
        .values({
          id: typeId,
          tenantId,
          code: typeCode,
          name: typeCode.replace("_", " ").toUpperCase(),
          icon: "Gamepad2",
          color: "#8B5CF6",
          active: true,
        })
        .returning();
      resType = insertedType;
    }

    const resourceId = `res-${typeCode}-${crypto.randomUUID().slice(0, 8)}`;
    const deviceToken =
      parsed.data.deviceToken ||
      `kiosk-${typeCode}-${Math.floor(1000 + Math.random() * 9000)}`;

    await db.insert(resources).values({
      id: resourceId,
      tenantId,
      outletId,
      typeId: resType.id,
      name,
      status: "available",
      hourlyRatePaise,
      active: true,
    });

    await db.insert(devices).values({
      id: `dev-${resourceId}`,
      tenantId,
      resourceId,
      tokenHash: hashDeviceToken(deviceToken),
      deviceToken,
      name: `${name} Kiosk Tablet`,
      lastSeenAt: new Date(),
      active: true,
    });

    await db.insert(auditLog).values({
      tenantId,
      actorId: auth.session.userId,
      actorName: auth.session.name,
      actorRole: auth.session.role,
      action: "create_resource",
      entity: "resource",
      entityId: resourceId,
      reason: `Added new table/station: ${name} (${typeCode}) at ₹${hourlyRatePaise / 100}/hr`,
    });

    const scoped = getScopedDb(tenantId);
    const created = await scoped.getResourceById(resourceId);

    return NextResponse.json({ success: true, resource: created });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to create resource" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireAuthSession("manage:outlets");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { id, name, hourlyRatePaise, status } = body;

    const updateValues: Partial<typeof resources.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (name) updateValues.name = name;
    if (hourlyRatePaise !== undefined) updateValues.hourlyRatePaise = hourlyRatePaise;
    if (status) updateValues.status = status;

    const [updated] = await db
      .update(resources)
      .set(updateValues)
      .where(and(eq(resources.tenantId, auth.tenantId), eq(resources.id, id)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Resource not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, resource: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update resource" },
      { status: 500 }
    );
  }
}
