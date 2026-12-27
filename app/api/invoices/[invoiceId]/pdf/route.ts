import { NextRequest, NextResponse } from "next/server";
import { eq, inArray, sql } from "drizzle-orm";
import type { InvoiceFoodLinePdf, InvoicePdfData } from "@/lib/pdf/invoice-template";
import { renderInvoicePdfBuffer } from "@/lib/pdf/pdf-lib-renderers";
import {
  db,
  customers,
  foodOrderItems,
  foodOrders,
  invoices,
  outlets,
  payments,
  pricingPlans,
  resources,
  resourceTypes,
  sessions,
  tenants,
} from "@/lib/db";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ invoiceId: string }> }
) {
  try {
    const { invoiceId } = await params;

    const [invoice] = await db
      .select()
      .from(invoices)
      .where(sql`(${invoices.id} = ${invoiceId} OR ${invoices.invoiceNo} = ${invoiceId})`)
      .limit(1);

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, invoice.tenantId))
      .limit(1);

    const [outlet] = await db
      .select()
      .from(outlets)
      .where(eq(outlets.id, invoice.outletId))
      .limit(1);

    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, invoice.customerId))
      .limit(1);

    const [session] = invoice.sessionId
      ? await db.select().from(sessions).where(eq(sessions.id, invoice.sessionId)).limit(1)
      : [];

    const [resource] = session
      ? await db.select().from(resources).where(eq(resources.id, session.resourceId)).limit(1)
      : [];

    const [resType] = resource
      ? await db.select().from(resourceTypes).where(eq(resourceTypes.id, resource.typeId)).limit(1)
      : [];

    const [plan] = session?.planId
      ? await db.select().from(pricingPlans).where(eq(pricingPlans.id, session.planId)).limit(1)
      : [];

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.invoiceId, invoice.id))
      .limit(1);

    const linkedOrders = await db
      .select()
      .from(foodOrders)
      .where(eq(foodOrders.invoiceId, invoice.id));

    const foodPdfLines: InvoiceFoodLinePdf[] = [];
    if (linkedOrders.length > 0) {
      const orderMap = new Map(linkedOrders.map((o) => [o.id, o]));
      const fItems = await db
        .select()
        .from(foodOrderItems)
        .where(inArray(foodOrderItems.orderId, linkedOrders.map((o) => o.id)));
      for (const fi of fItems) {
        const parent = orderMap.get(fi.orderId);
        foodPdfLines.push({
          kotNo: parent?.kotNo || "KOT",
          itemName: fi.itemName,
          qty: fi.qty,
          unitPricePaise: fi.unitPricePaise,
          gstRate: fi.gstRate,
          lineSubtotalPaise: fi.lineSubtotalPaise,
          lineTaxPaise: fi.lineTaxPaise,
          lineTotalPaise: fi.lineTotalPaise,
        });
      }
    }

    const startedAtDate = session?.startedAt
      ? new Date(session.startedAt)
      : new Date(invoice.issuedAt.getTime() - 3600000);
    const endedAtDate = session?.endedAt ? new Date(session.endedAt) : new Date(invoice.issuedAt);

    const durationMinutes = Math.max(
      1,
      Math.round((endedAtDate.getTime() - startedAtDate.getTime()) / 60000) -
        Math.round((session?.pausedTotalSec || 0) / 60)
    );

    const hourlyRs = Math.round((resource?.hourlyRatePaise || plan?.ratePaise || 30000) / 100);

    const invoiceData: InvoicePdfData = {
      invoiceNo: invoice.invoiceNo,
      issueDate: new Date(invoice.issuedAt).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }),
      tenantName: tenant?.name || "Ps07 Gaming Arena",
      outletName: outlet?.name || "Nexus Mall Flagship Arena",
      gstin: tenant?.gstin || "07AAACK1234F1Z8",
      upiVpa: tenant?.upiVpa || "ps07gaming@upi",
      customerPhone: customer?.phone || "N/A",
      customerName: customer?.name || "Guest Gamer",
      tableName:
        resource?.name ||
        (linkedOrders[0]?.orderType === "home_delivery"
          ? `Society Delivery: Flat ${linkedOrders[0].deliveryFlatNo || ""}`
          : "Gaming Station"),
      resourceTypeName:
        resType?.code ||
        (linkedOrders[0]?.orderType === "home_delivery"
          ? linkedOrders[0].deliverySociety || "HOME DELIVERY"
          : "snooker"),
      startedAt: startedAtDate.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }),
      endedAt: endedAtDate.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }),
      durationMinutes,
      planName: plan?.name || "Hourly Standard Plan",
      rateDescription:
        plan?.rounding === "none"
          ? `₹${hourlyRs} / hour (Live per-minute billing)`
          : `₹${hourlyRs} / hour (${plan?.billingIncrementMin || 15}m billing block)`,
      subtotalPaise: invoice.subtotalPaise,
      gstPaise: invoice.gstPaise,
      gamingSubtotalPaise: invoice.gamingSubtotalPaise ?? invoice.subtotalPaise,
      gamingGstRate: invoice.gstRate,
      gamingGstPaise: invoice.gamingGstPaise ?? invoice.gstPaise,
      foodSubtotalPaise: invoice.foodSubtotalPaise ?? 0,
      foodGstPaise: invoice.foodGstPaise ?? 0,
      foodItems: foodPdfLines,
      totalPaise: invoice.totalPaise,
      paymentMethod: (payment?.method as InvoicePdfData["paymentMethod"]) || (invoice.status === "paid" ? "upi" : "cash"),
      paymentRef: payment?.providerRef || invoice.invoiceNo,
      status: invoice.status as InvoicePdfData["status"],
    };

    const pdfBytes = await renderInvoicePdfBuffer(invoiceData);

    return new Response(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="Invoice_${invoiceData.invoiceNo}.pdf"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error: any) {
    console.error("Failed to generate PDF invoice:", error);
    return NextResponse.json(
      { error: "Failed to render invoice PDF", details: error.message },
      { status: 500 }
    );
  }
}
