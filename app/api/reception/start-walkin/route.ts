import { NextResponse } from "next/server";
import { getScopedDb } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { z } from "zod";

const startWalkinSchema = z.object({
  resourceId: z.string(),
  phone: z.string().min(10).max(15),
  customerName: z.string().optional(),
  reason: z.string().min(3, "Staff must provide a reason for manual walk-in start"),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("start:session_manual");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = startWalkinSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid parameters. Reason is mandatory for staff manual start." },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(auth.tenantId);
    const session = await scoped.startSession({
      resourceId: parsed.data.resourceId,
      customerPhone: parsed.data.phone,
      customerName: parsed.data.customerName,
      startedBy: "staff",
      staffUserId: auth.session.userId,
      staffName: auth.session.name,
      notes: parsed.data.reason,
    });

    return NextResponse.json({ success: true, session });
  } catch (err: any) {
    const msg = err?.message || "Failed to start walk-in session";
    const isConflict = msg.includes("no longer available") || msg.includes("currently");
    return NextResponse.json({ error: msg }, { status: isConflict ? 409 : 500 });
  }
}
