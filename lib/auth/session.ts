import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifySessionToken, AUTH_COOKIE_NAME, SessionPayload } from "./jwt";
import { hasPermission, Permission } from "@/lib/rbac";

export const DEFAULT_TENANT_ID = "tenant-kgz-001";
export const DEFAULT_OUTLET_ID = "outlet-kgz-mall-001";

/**
 * Reads and verifies the current staff/owner session from the httpOnly JWT cookie.
 */
export async function getAuthSession(): Promise<SessionPayload | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

/**
 * Enforces authentication and optional RBAC permission on a Route Handler.
 * Returns { session } on success or { errorResponse } on failure.
 */
export async function requireAuthSession(
  permission?: Permission
): Promise<
  | { session: SessionPayload; tenantId: string; errorResponse?: undefined }
  | { session?: undefined; tenantId?: undefined; errorResponse: NextResponse }
> {
  const session = await getAuthSession();
  if (!session) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }

  if (permission && !hasPermission(session.role, permission)) {
    return {
      errorResponse: NextResponse.json(
        { error: `Forbidden: missing permission '${permission}'` },
        { status: 403 }
      ),
    };
  }

  return {
    session,
    tenantId: session.tenantId || DEFAULT_TENANT_ID,
  };
}
