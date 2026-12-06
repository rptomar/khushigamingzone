import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, invoices } from "@/lib/db";
import { getScopedDb } from "@/lib/db/scoped";
import { env } from "@/lib/validation/env";
import { z } from "zod";

const simulateSchema = z.object({
  invoiceId: z.string(),
  method: z.enum(["upi", "cash", "card", "membership", "wallet"]).default("upi"),
  providerRef: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    if (env.PAYMENT_PROVIDER !== "mock" && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Mock payment simulation is disabled in live payment mode" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = simulateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payment simulation parameters" }, { status: 400 });
    }

    const [inv] = await db
      .select({ id: invoices.id, tenantId: invoices.tenantId })
      .from(invoices)
      .where(eq(invoices.id, parsed.data.invoiceId))
      .limit(1);

    if (!inv) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    const scoped = getScopedDb(inv.tenantId);
    const result = await scoped.markPaymentReceived({
      invoiceId: inv.id,
      method: parsed.data.method,
      receivedBy: parsed.data.method === "upi" ? "razorpay_webhook" : "Receptionist Staff",
      actorId: "mock_simulator",
      actorRole: "system",
      providerRef: parsed.data.providerRef || `SIM-PAY-${Date.now()}`,
      notes: "Simulated payment verification",
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to simulate payment" }, { status: 500 });
  }
}
