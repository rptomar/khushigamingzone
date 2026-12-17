import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, auditLog, users } from "@/lib/db";
import { getScopedDb, resolveDeviceByToken } from "@/lib/db/scoped";
import { verifyPassword } from "@/lib/auth/jwt";
import { getAuthSession } from "@/lib/auth/session";
import {
  attachKioskPairCookie,
  createUpdatedKioskPairToken,
} from "@/lib/auth/kiosk";

const pairSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("pin"),
    pin: z.string().min(4).max(16),
  }),
  z.object({
    mode: z.literal("staff"),
    email: z.string().email(),
    password: z.string().min(4),
  }),
  z.object({
    mode: z.literal("session"),
  }),
]);

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const device = await resolveDeviceByToken(deviceToken);
    if (!device) {
      return NextResponse.json(
        { error: "Kiosk device token is invalid or revoked" },
        { status: 404 }
      );
    }

    const body = await req.json();
    const parsed = pairSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid pairing request" },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(device.tenantId);
    const [tenant, resource] = await Promise.all([
      scoped.getTenant(),
      scoped.getResourceById(device.resourceId),
    ]);

    if (!tenant || !resource) {
      return NextResponse.json({ error: "Studio or table not found" }, { status: 404 });
    }

    let authorizedActorName = "Studio PIN";
    let authorizedActorId = "kiosk-pin";
    let authorizedActorRole = "staff";

    if (parsed.data.mode === "pin") {
      if (parsed.data.pin.trim() !== tenant.kioskPin) {
        return NextResponse.json(
          { error: "Incorrect Studio Kiosk Pairing PIN" },
          { status: 401 }
        );
      }
    } else if (parsed.data.mode === "staff") {
      let email = parsed.data.email.trim().toLowerCase();
      if (email.endsWith("@khushigaming.com")) {
        email = email.replace("@khushigaming.com", "@ps07gaming.com");
      }
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (!user || !user.active) {
        return NextResponse.json({ error: "Invalid staff credentials" }, { status: 401 });
      }
      const ok = await verifyPassword(parsed.data.password, user.passwordHash);
      if (!ok) {
        return NextResponse.json({ error: "Invalid staff credentials" }, { status: 401 });
      }
      const allowedRoles = ["super_admin", "owner", "manager", "receptionist"];
      if (!allowedRoles.includes(user.role)) {
        return NextResponse.json(
          { error: "Only Owner, Manager, Reception, or Super Admin can pair a kiosk tablet" },
          { status: 403 }
        );
      }
      if (user.role !== "super_admin" && user.tenantId !== device.tenantId) {
        return NextResponse.json(
          { error: "These credentials belong to a different gaming studio" },
          { status: 403 }
        );
      }
      authorizedActorId = user.id;
      authorizedActorName = user.name;
      authorizedActorRole = user.role;
    } else {
      const staffSession = await getAuthSession();
      if (!staffSession) {
        return NextResponse.json({ error: "No active staff login found" }, { status: 401 });
      }
      const allowedRoles = ["super_admin", "owner", "manager", "receptionist"];
      if (
        !allowedRoles.includes(staffSession.role) ||
        (staffSession.role !== "super_admin" && staffSession.tenantId !== device.tenantId)
      ) {
        return NextResponse.json(
          { error: "Active staff session is not authorized for this studio" },
          { status: 403 }
        );
      }
      authorizedActorId = staffSession.userId;
      authorizedActorName = staffSession.name;
      authorizedActorRole = staffSession.role;
    }

    const token = await createUpdatedKioskPairToken({
      deviceToken,
      pairingVersion: tenant.kioskPairingVersion || 1,
    });

    await db.insert(auditLog).values({
      tenantId: device.tenantId,
      actorId: authorizedActorId,
      actorName: authorizedActorName,
      actorRole: authorizedActorRole,
      action: "pair_kiosk_tablet",
      entity: "device",
      entityId: device.deviceId,
      reason: `Authorized kiosk tablet for ${resource.name} via ${parsed.data.mode}`,
      ipAddress: req.headers.get("x-forwarded-for") || "unknown",
    });

    const res = NextResponse.json({
      success: true,
      paired: true,
      tableName: resource.name,
      tenantName: tenant.name,
    });
    return attachKioskPairCookie(res, token);
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to pair kiosk tablet" },
      { status: 500 }
    );
  }
}
