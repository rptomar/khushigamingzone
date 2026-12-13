import { NextResponse } from "next/server";
import {
  getScopedDb,
  MAX_BREAK_SECONDS,
  PAYMENT_DEADLINE_MINUTES,
  resolveDeviceByToken,
} from "@/lib/db/scoped";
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
    let upiDeepLink: string | null = null;
    let breakUsedSeconds = 0;
    let breakRemainingSeconds = MAX_BREAK_SECONDS;
    let isBreakOverdue = false;
    let effectivePausedSec = 0;
    let paymentRemainingSeconds: number | null = null;
    let isPaymentOverdue = false;

    if (activeSession) {
      if (
        activeSession.status === "paused" ||
        activeSession.status === "billed" ||
        resource.status === "awaiting_payment"
      ) {
        await scoped.checkBreakAndOverdueAnomalies();
      }

      const startedAt = new Date(activeSession.startedAt);
      const currentPauseSec =
        activeSession.status === "paused" && activeSession.lastPausedAt
          ? Math.max(
              0,
              Math.floor((now.getTime() - new Date(activeSession.lastPausedAt).getTime()) / 1000)
            )
          : 0;

      breakUsedSeconds = activeSession.pausedTotalSec + currentPauseSec;
      breakRemainingSeconds = Math.max(0, MAX_BREAK_SECONDS - breakUsedSeconds);
      isBreakOverdue =
        activeSession.status === "paused" && breakUsedSeconds > MAX_BREAK_SECONDS;

      // Free pause exclusion is capped at MAX_BREAK_SECONDS (10 mins)
      effectivePausedSec = Math.min(MAX_BREAK_SECONDS, breakUsedSeconds);
      const effectiveEnd = activeSession.endedAt ? new Date(activeSession.endedAt) : now;

      elapsedSeconds = Math.max(
        0,
        Math.floor((effectiveEnd.getTime() - startedAt.getTime()) / 1000) - effectivePausedSec
      );

      const plan = await scoped.getPlanConfigForResource(resource, activeSession.planId);
      const chargeResult = computeCharge({
        plan,
        startedAt: activeSession.startedAt,
        endedAt: effectiveEnd,
        now,
        pausedSec: effectivePausedSec,
      });

      runningAmountPaise = chargeResult.subtotalPaise;

      // If session is billed, fetch invoice & generate dynamic UPI QR from tenant VPA
      if (activeSession.status === "billed" || resource.status === "awaiting_payment") {
        const invoice = await scoped.getInvoiceBySessionId(activeSession.id);
        if (invoice) {
          invoiceData = invoice;
          if (invoice.status === "issued") {
            const deadlineMs =
              new Date(invoice.issuedAt).getTime() + PAYMENT_DEADLINE_MINUTES * 60 * 1000;
            const diffSec = Math.floor((deadlineMs - now.getTime()) / 1000);
            paymentRemainingSeconds = Math.max(0, diffSec);
            isPaymentOverdue = diffSec < 0;
          }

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
          upiDeepLink = qrResult.upiUri;
        }
      }
    }

    return NextResponse.json({
      serverTimeMs: now.getTime(),
      resource,
      session: activeSession,
      elapsedSeconds,
      effectivePausedSec,
      runningAmountPaise,
      invoice: invoiceData,
      upiQrDataUrl,
      upiDeepLink,
      breakLimitSeconds: MAX_BREAK_SECONDS,
      breakUsedSeconds,
      breakRemainingSeconds,
      isBreakOverdue,
      paymentDeadlineMinutes: PAYMENT_DEADLINE_MINUTES,
      paymentRemainingSeconds,
      isPaymentOverdue,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch kiosk state" },
      { status: 500 }
    );
  }
}
