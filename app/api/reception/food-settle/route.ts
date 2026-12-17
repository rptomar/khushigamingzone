import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthSession } from "@/lib/auth/session";
import { getScopedDb } from "@/lib/db/scoped";

const settleFoodSchema = z.object({
  resourceId: z.string().min(1),
  method: z.enum(["upi", "cash", "card"]),
  notes: z.string().max(200).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession("mark:payment_paid");
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const parsed = settleFoodSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid settlement input" },
        { status: 400 }
      );
    }

    const scoped = getScopedDb(auth.tenantId);
    const settled = await scoped.settleStandaloneFoodOrders({
      resourceId: parsed.data.resourceId,
      method: parsed.data.method,
      receivedBy: auth.session.name,
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      notes: parsed.data.notes,
    });

    return NextResponse.json({
      invoice: settled.invoice,
      payment: settled.payment,
      invoiceNo: settled.invoiceNo,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to settle table food orders" },
      { status: 400 }
    );
  }
}
