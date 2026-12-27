import { NextResponse } from "next/server";
import {
  getScopedDb,
  MAX_BREAK_SECONDS,
  PAYMENT_DEADLINE_MINUTES,
  resolveAuthorizedKioskDevice,
} from "@/lib/db/scoped";
import { getAuthSession } from "@/lib/auth/session";
import { computeCharge } from "@/lib/domain/pricing";
import { getPaymentProvider } from "@/lib/providers/payment";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ deviceToken: string }> }
) {
  try {
    const { deviceToken } = await params;
    const authCheck = await resolveAuthorizedKioskDevice(deviceToken);

    if (authCheck.status === "not_found") {
      return NextResponse.json(
        { error: "Kiosk device token is invalid or revoked" },
        { status: 404 }
      );
    }

    const device = authCheck.device;
    const scoped = getScopedDb(device.tenantId);

    if (authCheck.status === "unpaired") {
      const [resource, staffSession] = await Promise.all([
        scoped.getResourceById(device.resourceId),
        getAuthSession(),
      ]);
      const canStaffSessionPair = Boolean(
        staffSession &&
          ["super_admin", "owner", "manager", "receptionist"].includes(staffSession.role) &&
          (staffSession.role === "super_admin" || staffSession.tenantId === device.tenantId)
      );
      return NextResponse.json({
        paired: false,
        canStaffSessionPair,
        tenantName: authCheck.tenantName,
        tenant: authCheck.tenant,
        resource: resource
          ? { id: resource.id, name: resource.name, typeCode: resource.typeCode, status: "locked" }
          : null,
      });
    }

    const [resource, tenant] = await Promise.all([
      scoped.getResourceById(device.resourceId),
      scoped.getTenant(),
    ]);

    if (!resource) {
      return NextResponse.json({ error: "Resource not found for device" }, { status: 404 });
    }

    const foodEnabled = Boolean(tenant?.foodEnabled);
    const [activeSession, foodMenu, tableOrders] = await Promise.all([
      scoped.getActiveSessionForResource(resource.id),
      foodEnabled ? scoped.getFoodMenu(true) : Promise.resolve([]),
      foodEnabled
        ? scoped.getFoodOrders({ resourceId: resource.id, unbilledOnly: true, limit: 30 })
        : Promise.resolve([]),
    ]);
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

    // Include billed food orders too when showing the invoice summary screen
    const invoiceFoodOrders =
      invoiceData?.id && foodEnabled
        ? (await scoped.getFoodOrders({ sessionId: activeSession?.id, limit: 30 })).filter(
            (o) => o.invoiceId === invoiceData.id || o.status !== "cancelled"
          )
        : tableOrders;

    const foodTotals = invoiceFoodOrders.reduce(
      (acc, o) => {
        if (o.status === "cancelled") return acc;
        acc.subtotalPaise += o.subtotalPaise;
        acc.taxPaise += o.taxPaise;
        acc.totalPaise += o.totalPaise;
        acc.count += 1;
        return acc;
      },
      { subtotalPaise: 0, taxPaise: 0, totalPaise: 0, count: 0 }
    );

    return NextResponse.json({
      paired: true,
      serverTimeMs: now.getTime(),
      tenantName: tenant?.name || authCheck.tenantName || "Gaming Studio",
      tenant: tenant
        ? {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            logoUrl: tenant.logoUrl,
            brandColor: tenant.brandColor,
          }
        : authCheck.tenant,
      resource,
      session: activeSession,
      elapsedSeconds,
      effectivePausedSec,
      runningAmountPaise,
      invoice: invoiceData,
      upiQrDataUrl,
      upiDeepLink,
      foodEnabled,
      foodMenu,
      foodOrders: invoiceFoodOrders,
      foodTotals,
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
