import { NextResponse } from "next/server";
import { getScopedDb } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { z } from "zod";

const confirmStopSchema = z.object({
  sessionId: z.string(),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("confirm:session_stop");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = confirmStopSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
    }

    const scoped = getScopedDb(auth.tenantId);
    const result = await scoped.confirmStopSession(parsed.data.sessionId, {
      id: auth.session.userId,
      name: auth.session.name,
      role: auth.session.role,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    const msg = err?.message || "Failed to confirm stop";
    const isConflict = msg.includes("already") || msg.includes("Illegal");
    return NextResponse.json({ error: msg }, { status: isConflict ? 409 : 500 });
  }
}
