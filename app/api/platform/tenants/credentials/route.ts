import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, auditLog, outlets, tenants, users } from "@/lib/db";
import { hashPassword, encryptCredentialSecret } from "@/lib/auth/jwt";
import { DEFAULT_TENANT_ID, requireAuthSession } from "@/lib/auth/session";

function generatePanelPassword(): string {
  const digits = crypto.randomInt(1000, 9999);
  const chars = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `Ps07#${chars}${digits}`;
}

const credentialsActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reset_user_password"),
    tenantId: z.string().min(1),
    userId: z.string().min(1),
  }),
  z.object({
    action: z.literal("provision_missing_roles"),
    tenantId: z.string().min(1),
  }),
  z.object({
    action: z.literal("reset_missing_passwords"),
    tenantId: z.string().min(1),
  }),
  z.object({
    action: z.literal("rotate_kiosk_pin"),
    tenantId: z.string().min(1),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:tenants");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = credentialsActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials request" },
        { status: 400 }
      );
    }

    const { tenantId } = parsed.data;
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    if (!tenant) {
      return NextResponse.json({ error: "Studio tenant not found" }, { status: 404 });
    }

    if (parsed.data.action === "rotate_kiosk_pin") {
      const nextPin = String(crypto.randomInt(100000, 999999));
      const [updated] = await db
        .update(tenants)
        .set({
          kioskPin: nextPin,
          kioskPairingVersion: sql`${tenants.kioskPairingVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId))
        .returning();

      await db.insert(auditLog).values({
        tenantId: DEFAULT_TENANT_ID,
        actorId: auth.session.userId,
        actorName: auth.session.name,
        actorRole: auth.session.role,
        action: "superadmin_rotate_kiosk_pin",
        entity: "tenant",
        entityId: tenantId,
        reason: `Super Admin rotated Kiosk Pairing PIN for '${tenant.name}' (v${updated.kioskPairingVersion})`,
      });

      return NextResponse.json({
        success: true,
        kioskPin: updated.kioskPin,
        kioskPairingVersion: updated.kioskPairingVersion,
      });
    }

    if (parsed.data.action === "reset_user_password") {
      const [targetUser] = await db
        .select()
        .from(users)
        .where(and(eq(users.tenantId, tenantId), eq(users.id, parsed.data.userId)))
        .limit(1);

      if (!targetUser) {
        return NextResponse.json({ error: "Staff user not found in this studio" }, { status: 404 });
      }

      const newPassword = generatePanelPassword();
      const passwordHash = await hashPassword(newPassword);

      await db
        .update(users)
        .set({
          passwordHash,
          provisionedPasswordEnc: encryptCredentialSecret(newPassword),
          updatedAt: new Date(),
        })
        .where(and(eq(users.tenantId, tenantId), eq(users.id, targetUser.id)));

      await db.insert(auditLog).values({
        tenantId: DEFAULT_TENANT_ID,
        actorId: auth.session.userId,
        actorName: auth.session.name,
        actorRole: auth.session.role,
        action: "superadmin_reset_password",
        entity: "user",
        entityId: targetUser.id,
        reason: `Super Admin reset password for ${targetUser.email} (${targetUser.role}) in '${tenant.name}'`,
      });

      const panelUrl =
        targetUser.role === "kitchen"
          ? "/kitchen"
          : targetUser.role === "receptionist"
          ? "/reception"
          : targetUser.role === "super_admin" || targetUser.role === "reseller"
          ? "/platform"
          : "/owner";

      return NextResponse.json({
        success: true,
        credential: {
          userId: targetUser.id,
          name: targetUser.name,
          email: targetUser.email,
          role: targetUser.role,
          panelUrl,
          password: newPassword,
        },
      });
    }

    if (parsed.data.action === "reset_missing_passwords") {
      const studioUsers = await db
        .select()
        .from(users)
        .where(eq(users.tenantId, tenantId));

      const revealed: Array<{ userId: string; email: string; role: string; password: string }> = [];
      for (const u of studioUsers) {
        if (u.provisionedPasswordEnc) continue;
        const nextPass = generatePanelPassword();
        const passwordHash = await hashPassword(nextPass);
        await db
          .update(users)
          .set({
            passwordHash,
            provisionedPasswordEnc: encryptCredentialSecret(nextPass),
            updatedAt: new Date(),
          })
          .where(and(eq(users.tenantId, tenantId), eq(users.id, u.id)));
        revealed.push({
          userId: u.id,
          email: u.email,
          role: u.role,
          password: nextPass,
        });
      }

      if (revealed.length > 0) {
        await db.insert(auditLog).values({
          tenantId: DEFAULT_TENANT_ID,
          actorId: auth.session.userId,
          actorName: auth.session.name,
          actorRole: auth.session.role,
          action: "superadmin_reveal_legacy_passwords",
          entity: "tenant",
          entityId: tenantId,
          reason: `Generated and encrypted revealable credentials for ${revealed.length} legacy staff user(s) in '${tenant.name}'`,
        });
      }

      return NextResponse.json({
        success: true,
        updatedCount: revealed.length,
        credentials: revealed,
      });
    }

    // provision_missing_roles
    const [existingUsers, tenantOutlets] = await Promise.all([
      db.select().from(users).where(eq(users.tenantId, tenantId)),
      db.select().from(outlets).where(eq(outlets.tenantId, tenantId)),
    ]);
    const defaultOutletId = tenantOutlets[0]?.id || "outlet-kgz-mall-001";
    const existingRoles = new Set(existingUsers.map((u) => u.role));

    const defs: Array<{ role: "owner" | "manager" | "receptionist" | "kitchen"; label: string; emailPrefix: string; panelUrl: string }> = [
      { role: "owner", label: "Studio Owner", emailPrefix: "owner", panelUrl: "/owner" },
      { role: "manager", label: "Shift Manager", emailPrefix: "manager", panelUrl: "/owner" },
      { role: "receptionist", label: "Reception Desk", emailPrefix: "reception", panelUrl: "/reception" },
      { role: "kitchen", label: "Kitchen Display (KDS)", emailPrefix: "kitchen", panelUrl: "/kitchen" },
    ];

    const createdAccounts: Array<{
      role: string;
      label: string;
      email: string;
      password: string;
      panelUrl: string;
    }> = [];

    for (const def of defs) {
      if (existingRoles.has(def.role)) continue;
      const password = generatePanelPassword();
      const passwordHash = await hashPassword(password);
      const email = `${def.emailPrefix}@${tenant.slug}.com`;

      await db
        .insert(users)
        .values({
          tenantId,
          outletIds: [defaultOutletId],
          name: `${tenant.name} ${def.label}`,
          email,
          phone: tenantOutlets[0]?.phone || "9876543210",
          passwordHash,
          provisionedPasswordEnc: encryptCredentialSecret(password),
          role: def.role,
          active: true,
        })
        .onConflictDoNothing();

      createdAccounts.push({
        role: def.role,
        label: def.label,
        email,
        password,
        panelUrl: def.panelUrl,
      });
    }

    if (createdAccounts.length > 0) {
      await db.insert(auditLog).values({
        tenantId: DEFAULT_TENANT_ID,
        actorId: auth.session.userId,
        actorName: auth.session.name,
        actorRole: auth.session.role,
        action: "superadmin_provision_roles",
        entity: "tenant",
        entityId: tenantId,
        reason: `Provisioned ${createdAccounts.length} missing staff login(s) for '${tenant.name}'`,
      });
    }

    return NextResponse.json({
      success: true,
      kioskPin: tenant.kioskPin,
      createdAccounts,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to manage studio credentials" },
      { status: 500 }
    );
  }
}
