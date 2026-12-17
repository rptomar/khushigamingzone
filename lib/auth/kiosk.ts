import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import { env } from "@/lib/validation/env";

export const KIOSK_PAIR_COOKIE_NAME = "kgz_kiosk_pair";
const secretKey = new TextEncoder().encode(env.JWT_SECRET);

export interface KioskPairPayload {
  /** Map of deviceToken -> tenant.kioskPairingVersion */
  paired: Record<string, number>;
}

export async function readKioskPairCookie(): Promise<KioskPairPayload> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(KIOSK_PAIR_COOKIE_NAME)?.value;
    if (!raw) return { paired: {} };
    const { payload } = await jwtVerify(raw, secretKey);
    const map = (payload as unknown as KioskPairPayload)?.paired;
    if (map && typeof map === "object") {
      return { paired: map };
    }
    return { paired: {} };
  } catch {
    return { paired: {} };
  }
}

export async function isKioskDeviceAuthorized(params: {
  deviceToken: string;
  requiredPairingVersion: number;
}): Promise<boolean> {
  const payload = await readKioskPairCookie();
  return payload.paired[params.deviceToken] === params.requiredPairingVersion;
}

export async function createUpdatedKioskPairToken(params: {
  deviceToken: string;
  pairingVersion: number;
}): Promise<string> {
  const current = await readKioskPairCookie();
  const nextPaired: Record<string, number> = {
    ...current.paired,
    [params.deviceToken]: params.pairingVersion,
  };
  // Keep cookie compact (at most last 16 paired tables in same browser)
  const keys = Object.keys(nextPaired);
  if (keys.length > 16) {
    delete nextPaired[keys[0]];
  }
  return new SignJWT({ paired: nextPaired })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("365d")
    .sign(secretKey);
}

export function attachKioskPairCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set({
    name: KIOSK_PAIR_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365, // 1 year tablet pairing
  });
  return res;
}

export function buildUnpairedKioskResponse() {
  return NextResponse.json(
    {
      error: "Kiosk tablet is not paired to this gaming studio. Staff pairing PIN required.",
      requiresPairing: true,
    },
    { status: 401 }
  );
}
