import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getPaymentProvider } from "@/lib/providers/payment";
import { db, invoices } from "@/lib/db";
import { getScopedDb } from "@/lib/db/scoped";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature") || "";

    const paymentProvider = getPaymentProvider();
    const verification = await paymentProvider.verifyWebhook(rawBody, signature);

    if (!verification.verified) {
      console.warn("Razorpay Webhook verification failed:", verification.error);
      return NextResponse.json(
        { error: "Invalid webhook signature", details: verification.error },
        { status: 400 }
      );
    }

    const { invoiceId, paymentId, method } = verification;

    if (!invoiceId) {
      return NextResponse.json({ status: "acknowledged" });
    }

    // Lookup invoice in PostgreSQL by id or sequential invoice_no
    const [invoice] = await db
      .select()
      .from(invoices)
      .where(sql`(${invoices.id} = ${invoiceId} OR ${invoices.invoiceNo} = ${invoiceId})`)
      .limit(1);

    if (!invoice) {
      console.warn(`Webhook received for unknown invoice: ${invoiceId}`);
      return NextResponse.json({ status: "invoice_not_found" }, { status: 404 });
    }

    // Idempotency check
    if (invoice.status === "paid") {
      return NextResponse.json({
        status: "ok",
        message: "Invoice already marked as paid",
      });
    }

    const scoped = getScopedDb(invoice.tenantId);
    const result = await scoped.markPaymentReceived({
      invoiceId: invoice.id,
      method: (method as "upi" | "cash" | "card" | "membership" | "wallet") || "upi",
      receivedBy: "razorpay_webhook",
      actorId: "razorpay_webhook",
      actorRole: "system",
      providerRef: paymentId || `pay_${Date.now()}`,
      notes: `Webhook online payment received (${paymentId || "verified"})`,
    });

    return NextResponse.json({
      status: "ok",
      invoiceId: result.invoice.id,
      paymentId: result.payment.id,
      message: "Payment reconciled, table freed & WhatsApp invoice dispatched",
    });
  } catch (error: any) {
    console.error("Razorpay webhook processing error:", error);
    return NextResponse.json(
      { error: "Webhook processing failed", details: error.message },
      { status: 500 }
    );
  }
}
