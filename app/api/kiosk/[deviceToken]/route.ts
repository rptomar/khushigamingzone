import { NextResponse } from "next/server";
import { getScopedDb, resolveDeviceByToken } from "@/lib/db/scoped";
import { computeCharge } from "@/lib/domain/pricing";
import { getPaymentProvider } from "@/lib/providers/payment";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const device = await resolveDeviceByToken(deviceToken);

    if (!device) {
      return NextResponse.json(
        { error: "Kiosk device token is invalid or revoked" },
        { status: 404 }
      );
    }

    const scoped = getScopedDb(device.tenantId);
    const resource = await scoped.getResourceById(device.resourceId);

    if (!resource) {
      return NextResponse.json({ error: "Resource not found for device" }, { status: 404 });
    }

    const activeSession = await scoped.getActiveSessionForResource(resource.id);
    const now = new Date();
    let elapsedSeconds = 0;
    let runningAmountPaise = 0;
    let invoiceData: any = null;
    let upiQrDataUrl: string | null = null;

    if (activeSession) {
      const startedAt = new Date(activeSession.startedAt);
      const effectiveEnd =
        activeSession.status === "paused" && activeSession.lastPausedAt
          ? new Date(activeSession.lastPausedAt)
          : activeSession.endedAt
          ? new Date(activeSession.endedAt)
          : now;

      elapsedSeconds = Math.max(
        0,
        Math.floor((effectiveEnd.getTime() - startedAt.getTime()) / 1000) -
          activeSession.pausedTotalSec
      );

      const plan = await scoped.getPlanConfigForResource(resource, activeSession.planId);
      const chargeResult = computeCharge({
        plan,
        startedAt: activeSession.startedAt,
        endedAt: effectiveEnd,
        now,
        pausedSec: activeSession.pausedTotalSec,
      });

      runningAmountPaise = chargeResult.subtotalPaise;

      // If session is billed, fetch invoice & generate dynamic UPI QR from tenant VPA
      if (activeSession.status === "billed" || resource.status === "awaiting_payment") {
        const invoice = await scoped.getInvoiceBySessionId(activeSession.id);
        if (invoice) {
          invoiceData = invoice;
          const tenant = await scoped.getTenant();
          const paymentProvider = getPaymentProvider();
          const qrResult = await paymentProvider.createUpiQr({
            invoiceId: invoice.id,
            invoiceNo: invoice.invoiceNo,
            amountPaise: invoice.totalPaise,
            upiVpa: tenant?.upiVpa || "ps07gaming@upi",
            merchantName: tenant?.name || "Ps07 Gaming Arena",
            note: `Session ${resource.name}`,
          });
          upiQrDataUrl = qrResult.qrDataUrl;
        }
      }
    }

    return NextResponse.json({
      resource,
      session: activeSession,
      elapsedSeconds,
      runningAmountPaise,
      invoice: invoiceData,
      upiQrDataUrl,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch kiosk state" },
      { status: 500 }
    );
  }
}
