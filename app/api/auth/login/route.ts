import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, users, auditLog } from "@/lib/db";
import { signSessionToken, verifyPassword, AUTH_COOKIE_NAME } from "@/lib/auth/jwt";
import { DEFAULT_TENANT_ID, DEFAULT_OUTLET_ID } from "@/lib/auth/session";
import type { Role } from "@/lib/rbac";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid credentials format" }, { status: 400 });
    }

    let normalizedEmail = parsed.data.email.toLowerCase().trim();
    if (normalizedEmail.endsWith("@khushigaming.com")) {
      normalizedEmail = normalizedEmail.replace("@khushigaming.com", "@ps07gaming.com");
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!user || !user.active) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    const isValid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!isValid) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    const tenantId = user.tenantId || DEFAULT_TENANT_ID;
    const outletIds = Array.isArray(user.outletIds) && user.outletIds.length > 0
      ? user.outletIds
      : [DEFAULT_OUTLET_ID];

    const token = await signSessionToken({
      userId: user.id,
      role: user.role as Role,
      tenantId,
      outletIds,
      name: user.name,
      email: user.email,
    });

    // Audit login event
    await db.insert(auditLog).values({
      tenantId,
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: "login",
      entity: "user",
      entityId: user.id,
      reason: "Staff portal password authentication",
      ipAddress: req.headers.get("x-forwarded-for") || "unknown",
      userAgent: req.headers.get("user-agent") || "unknown",
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId,
      },
    });

    response.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return response;
  } catch (err: any) {
    console.error("Login error:", err);
    return NextResponse.json({ error: err.message || "Login failed" }, { status: 500 });
  }
}
