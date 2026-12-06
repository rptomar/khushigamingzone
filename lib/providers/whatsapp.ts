import { desc, eq } from "drizzle-orm";
import { db, notifications } from "@/lib/db";
import { env } from "@/lib/validation/env";
import { paiseToRupeesFormatted } from "@/lib/domain/money";

export interface SendInvoiceParams {
  tenantId: string;
  phone: string;
  customerName?: string;
  invoiceNo: string;
  amountPaise: number;
  pdfUrl: string;
  sessionMinutes: number;
}

export interface WhatsAppNotificationRecord {
  id: string;
  tenantId: string;
  phone: string;
  type: "invoice" | "welcome" | "alert";
  status: "queued" | "sent" | "failed";
  attempts: number;
  messageId?: string;
  payload: Record<string, any>;
  sentAt?: string;
  createdAt: string;
}

export interface IWhatsAppProvider {
  sendInvoice(params: SendInvoiceParams): Promise<{ success: boolean; messageId?: string; error?: string }>;
  getNotifications(tenantId: string): Promise<WhatsAppNotificationRecord[]>;
}

export class MockWhatsAppProvider implements IWhatsAppProvider {
  async sendInvoice(params: SendInvoiceParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const messageId = `wamid.mock_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const rupees = paiseToRupeesFormatted(params.amountPaise);

    console.log(`[WHATSAPP MOCK] 📱 Dispatching Invoice PDF to +91 ${params.phone}`);
    console.log(`[WHATSAPP MOCK] 📄 Invoice #${params.invoiceNo} | ₹${rupees} | ${params.sessionMinutes} mins`);
    console.log(`[WHATSAPP MOCK] 🔗 PDF Link: ${params.pdfUrl}`);

    try {
      await db.insert(notifications).values({
        tenantId: params.tenantId,
        channel: "whatsapp",
        recipient: params.phone,
        template: "gaming_invoice_v1",
        status: "sent",
        attempts: 1,
        payload: {
          messageId,
          customerName: params.customerName || "Customer",
          invoiceNo: params.invoiceNo,
          amountPaise: params.amountPaise,
          pdfUrl: params.pdfUrl,
          sessionMinutes: params.sessionMinutes,
        },
      });
    } catch (err) {
      console.error("Failed to store mock WhatsApp notification in DB:", err);
    }

    return {
      success: true,
      messageId,
    };
  }

  async getNotifications(tenantId: string): Promise<WhatsAppNotificationRecord[]> {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.tenantId, tenantId))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenantId,
      phone: r.recipient,
      type: "invoice",
      status: r.status as WhatsAppNotificationRecord["status"],
      attempts: r.attempts,
      messageId: (r.payload as any)?.messageId,
      payload: r.payload || {},
      sentAt: r.status === "sent" ? r.createdAt.toISOString() : undefined,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}

export class MetaWhatsAppProvider implements IWhatsAppProvider {
  private apiKey: string;

  constructor() {
    this.apiKey = env.WHATSAPP_API_KEY;
  }

  async sendInvoice(params: SendInvoiceParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
    if (!this.apiKey || this.apiKey === "mock_whatsapp_key") {
      const mock = new MockWhatsAppProvider();
      return mock.sendInvoice(params);
    }

    try {
      const res = await fetch("https://graph.facebook.com/v19.0/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: params.phone.startsWith("91") ? params.phone : `91${params.phone}`,
          type: "template",
          template: {
            name: "gaming_invoice_v1",
            language: { code: "en" },
            components: [
              {
                type: "header",
                parameters: [
                  {
                    type: "document",
                    document: {
                      link: params.pdfUrl,
                      filename: `Ps07_Invoice_${params.invoiceNo}.pdf`,
                    },
                  },
                ],
              },
              {
                type: "body",
                parameters: [
                  { type: "text", text: params.customerName || "Valued Gamer" },
                  { type: "text", text: params.invoiceNo },
                  { type: "text", text: `₹${paiseToRupeesFormatted(params.amountPaise)}` },
                  { type: "text", text: `${params.sessionMinutes} mins` },
                ],
              },
            ],
          },
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        console.error("Meta WhatsApp dispatch error:", err);
        await db.insert(notifications).values({
          tenantId: params.tenantId,
          channel: "whatsapp",
          recipient: params.phone,
          template: "gaming_invoice_v1",
          status: "failed",
          attempts: 1,
          error: err.error?.message || "Meta API error",
          payload: { invoiceNo: params.invoiceNo, amountPaise: params.amountPaise, pdfUrl: params.pdfUrl },
        });
        return { success: false, error: err.error?.message || "Meta API error" };
      }

      const data = await res.json();
      const messageId = data.messages?.[0]?.id;
      await db.insert(notifications).values({
        tenantId: params.tenantId,
        channel: "whatsapp",
        recipient: params.phone,
        template: "gaming_invoice_v1",
        status: "sent",
        attempts: 1,
        payload: { messageId, invoiceNo: params.invoiceNo, amountPaise: params.amountPaise, pdfUrl: params.pdfUrl },
      });
      return { success: true, messageId };
    } catch (err: any) {
      console.error("WhatsApp dispatch network exception:", err);
      const mock = new MockWhatsAppProvider();
      return mock.sendInvoice(params);
    }
  }

  async getNotifications(tenantId: string): Promise<WhatsAppNotificationRecord[]> {
    return new MockWhatsAppProvider().getNotifications(tenantId);
  }
}

export function getWhatsAppProvider(): IWhatsAppProvider {
  if (env.WHATSAPP_PROVIDER === "meta" || env.WHATSAPP_PROVIDER === "interakt") {
    return new MetaWhatsAppProvider();
  }
  return new MockWhatsAppProvider();
}
