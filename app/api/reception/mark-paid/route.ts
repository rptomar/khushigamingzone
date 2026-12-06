import { NextResponse } from "next/server";
import { getScopedDb } from "@/lib/db/scoped";
import { requireAuthSession } from "@/lib/auth/session";
import { z } from "zod";

const markPaidSchema = z.object({
  invoiceId: z.string(),
  method: z.enum(["cash", "upi", "card", "membership", "wallet"]),
  reason: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuthSession("mark:payment_paid");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = markPaidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payment parameters" }, { status: 400 });
    }

    const scoped = getScopedDb(auth.tenantId);
    const result = await scoped.markPaymentReceived({
      invoiceId: parsed.data.invoiceId,
      method: parsed.data.method,
      receivedBy: auth.session.name,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      notes: parsed.data.reason || `Marked paid via ${parsed.data.method} at reception desk`,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    const msg = err?.message || "Failed to mark invoice paid";
    const isConflict =
      msg.includes("already paid") ||
      msg.includes("voided") ||
      msg.includes("Insufficient");
    return NextResponse.json({ error: msg }, { status: isConflict ? 409 : 500 });
  }
}
