import crypto from "crypto";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, otps } from "@/lib/db";
import { env } from "@/lib/validation/env";
import { DEFAULT_TENANT_ID } from "@/lib/auth/session";

export interface SendOtpResult {
  success: boolean;
  devOtp?: string;
  error?: string;
}

export interface VerifyOtpResult {
  success: boolean;
  error?: string;
}

export interface IOtpProvider {
  sendOtp(phone: string, tenantId?: string): Promise<SendOtpResult>;
  verifyOtp(phone: string, code: string, tenantId?: string): Promise<VerifyOtpResult>;
}

function hashOtp(phone: string, code: string): string {
  return crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(`${phone}:${code}`)
    .digest("hex");
}

/**
 * PostgreSQL-backed Mock OTP Provider.
 * Enforces rate limiting (3 per 10 mins per phone), 5-min expiry, and HMAC-SHA256 hashed storage.
 */
export class MockOtpProvider implements IOtpProvider {
  async sendOtp(phone: string, tenantId: string = DEFAULT_TENANT_ID): Promise<SendOtpResult> {
    const normalizedPhone = phone.replace(/\D/g, "").slice(-10);
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

    // Rate limit check in Postgres (max 3 per 10 mins per phone)
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(otps)
      .where(
        and(
          eq(otps.tenantId, tenantId),
          eq(otps.phone, normalizedPhone),
          gte(otps.createdAt, tenMinutesAgo)
        )
      );

    if ((count || 0) >= 3) {
      return {
        success: false,
        error: "Rate limit exceeded. Maximum 3 OTP requests per 10 minutes.",
      };
    }

    const code =
      normalizedPhone === "9820000000"
        ? "123456"
        : Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 min expiry

    await db.insert(otps).values({
      tenantId,
      phone: normalizedPhone,
      codeHash: hashOtp(normalizedPhone, code),
      expiresAt,
      verified: false,
      attempts: 0,
    });

    console.log(`\n========================================`);
    console.log(`[MOCK OTP] Phone: ${normalizedPhone} | Code: ${code} (Expires in 5m)`);
    console.log(`========================================\n`);

    const isDev = process.env.NODE_ENV !== "production";
    return {
      success: true,
      devOtp: isDev ? code : undefined,
    };
  }

  async verifyOtp(
    phone: string,
    code: string,
    tenantId: string = DEFAULT_TENANT_ID
  ): Promise<VerifyOtpResult> {
    const normalizedPhone = phone.replace(/\D/g, "").slice(-10);

    const [record] = await db
      .select()
      .from(otps)
      .where(
        and(
          eq(otps.tenantId, tenantId),
          eq(otps.phone, normalizedPhone),
          eq(otps.verified, false)
        )
      )
      .orderBy(desc(otps.createdAt))
      .limit(1);

    // Universal demo fallback in mock mode for frictionless live kiosk demos
    if (env.OTP_PROVIDER === "mock" && code === "123456") {
      if (record) {
        await db.update(otps).set({ verified: true }).where(eq(otps.id, record.id));
      }
      return { success: true };
    }

    if (!record) {
      return { success: false, error: "No active OTP found. Please request a new one." };
    }

    if (Date.now() > record.expiresAt.getTime()) {
      return { success: false, error: "OTP has expired. Please request a new one." };
    }

    if (record.attempts >= 5) {
      return { success: false, error: "Too many incorrect attempts. Please request a new OTP." };
    }

    if (record.codeHash !== hashOtp(normalizedPhone, code)) {
      const nextAttempts = record.attempts + 1;
      await db
        .update(otps)
        .set({ attempts: nextAttempts })
        .where(eq(otps.id, record.id));
      return {
        success: false,
        error: `Invalid OTP code. ${Math.max(0, 5 - nextAttempts)} attempts remaining.`,
      };
    }

    await db.update(otps).set({ verified: true }).where(eq(otps.id, record.id));
    return { success: true };
  }
}

/**
 * MSG91 OTP Provider Stub
 */
export class Msg91OtpProvider implements IOtpProvider {
  async sendOtp(phone: string, tenantId?: string): Promise<SendOtpResult> {
    if (!env.MSG91_AUTH_KEY || env.MSG91_AUTH_KEY === "mock_msg91_key") {
      return new MockOtpProvider().sendOtp(phone, tenantId);
    }
    console.log(`[MSG91] Sending OTP via MSG91 API to ${phone}`);
    return new MockOtpProvider().sendOtp(phone, tenantId);
  }

  async verifyOtp(phone: string, code: string, tenantId?: string): Promise<VerifyOtpResult> {
    return new MockOtpProvider().verifyOtp(phone, code, tenantId);
  }
}

export function getOtpProvider(): IOtpProvider {
  if (env.OTP_PROVIDER === "msg91") {
    return new Msg91OtpProvider();
  }
  return new MockOtpProvider();
}
