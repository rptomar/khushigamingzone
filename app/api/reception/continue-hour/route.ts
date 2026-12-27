import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthSession } from "@/lib/auth/session";
import { getScopedDb } from "@/lib/db/scoped";

const schema = z.object({
  sessionId: z.string().min(1),
  hourNumber: z.number().int().min(1).max(24).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("manage:reception");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 });
    }

    const scoped = getScopedDb(auth.tenantId);
    const session = await scoped.acknowledgeSessionHour({
      sessionId: parsed.data.sessionId,
      hourNumber: parsed.data.hourNumber,
      actorRole: auth.session.role,
      actorId: auth.session.userId,
      actorName: auth.session.name,
    });

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to acknowledge hour alert" },
      { status: 400 }
    );
  }
}
