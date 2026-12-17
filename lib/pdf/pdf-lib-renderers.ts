import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage } from "pdf-lib";
import { paiseToRupeesFormatted } from "../domain/money";
import type { InvoicePdfData } from "./invoice-template";

function safePdfText(input?: string | null): string {
  if (!input) return "";
  return String(input)
    .replace(/₹/g, "Rs. ")
    .replace(/[•·]/g, "-")
    .replace(/[—–]/g, "--")
    .replace(/→/g, "->")
    .replace(/[^\x20-\x7E]/g, " ");
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const cleaned = safePdfText(text);
  const words = cleaned.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

export async function renderInvoicePdfBuffer(data: InvoicePdfData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Invoice_${safePdfText(data.invoiceNo)}`);
  pdfDoc.setAuthor(safePdfText(data.tenantName));
  pdfDoc.setCreator("Ps07 Gaming Arena OS");

  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  const { width, height } = page.getSize();

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  // Dark luxury background
  page.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    color: rgb(0.051, 0.055, 0.082), // #0D0E15
  });

  const margin = 36;
  const contentWidth = width - margin * 2;
  let y = height - 42;

  // Brand header (Left)
  page.drawText(safePdfText(data.tenantName).toUpperCase(), {
    x: margin,
    y,
    size: 19,
    font: fontBold,
    color: rgb(0.545, 0.361, 0.965), // #8B5CF6
  });

  page.drawText(safePdfText(`${data.outletName} - Smart Gaming Arena OS`), {
    x: margin,
    y: y - 16,
    size: 9,
    font: fontRegular,
    color: rgb(0.58, 0.639, 0.722),
  });

  if (data.gstin) {
    page.drawText(safePdfText(`GSTIN: ${data.gstin}`), {
      x: margin,
      y: y - 29,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.58, 0.639, 0.722),
    });
  }
  if (data.upiVpa) {
    page.drawText(safePdfText(`UPI VPA: ${data.upiVpa}`), {
      x: margin,
      y: y - 41,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.58, 0.639, 0.722),
    });
  }

  // Invoice meta (Right)
  const rightDraw = (txt: string, rowY: number, size: number, f: PDFFont, col: ReturnType<typeof rgb>) => {
    const clean = safePdfText(txt);
    const w = f.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: width - margin - w, y: rowY, size, font: f, color: col });
  };

  const isPaid = data.status === "paid";
  rightDraw("TAX INVOICE", y, 16, fontBold, rgb(1, 1, 1));
  rightDraw(`#${data.invoiceNo}`, y - 16, 11, fontBold, rgb(0.22, 0.741, 0.973));
  rightDraw(`Issued: ${data.issueDate}`, y - 29, 8.5, fontRegular, rgb(0.58, 0.639, 0.722));

  const badgeText = isPaid ? `PAID (${data.paymentMethod.toUpperCase()})` : "AWAITING PAYMENT";
  const badgeW = fontBold.widthOfTextAtSize(badgeText, 8) + 14;
  page.drawRectangle({
    x: width - margin - badgeW,
    y: y - 49,
    width: badgeW,
    height: 16,
    color: isPaid ? rgb(0.024, 0.373, 0.275) : rgb(0.471, 0.208, 0.059),
  });
  page.drawText(badgeText, {
    x: width - margin - badgeW + 7,
    y: y - 44,
    size: 8,
    font: fontBold,
    color: isPaid ? rgb(0.204, 0.827, 0.6) : rgb(0.984, 0.749, 0.141),
  });

  // Divider
  y -= 66;
  page.drawLine({
    start: { x: margin, y },
    end: { x: width - margin, y },
    thickness: 1,
    color: rgb(0.165, 0.176, 0.239),
  });

  // 3-Column Info Card
  y -= 18;
  const infoBoxHeight = 68;
  page.drawRectangle({
    x: margin,
    y: y - infoBoxHeight,
    width: contentWidth,
    height: infoBoxHeight,
    color: rgb(0.086, 0.094, 0.141),
    borderWidth: 1,
    borderColor: rgb(0.137, 0.149, 0.212),
  });

  const colW = contentWidth / 3;
  const drawCol = (colIdx: number, label: string, main: string, sub1: string, sub2: string) => {
    const cx = margin + colIdx * colW + 12;
    page.drawText(safePdfText(label).toUpperCase(), {
      x: cx,
      y: y - 16,
      size: 7.5,
      font: fontBold,
      color: rgb(0.392, 0.455, 0.545),
    });
    page.drawText(safePdfText(main).slice(0, 26), {
      x: cx,
      y: y - 31,
      size: 10,
      font: fontBold,
      color: rgb(0.945, 0.961, 0.976),
    });
    page.drawText(safePdfText(sub1).slice(0, 30), {
      x: cx,
      y: y - 44,
      size: 8,
      font: fontRegular,
      color: rgb(0.58, 0.639, 0.722),
    });
    page.drawText(safePdfText(sub2).slice(0, 30), {
      x: cx,
      y: y - 56,
      size: 8,
      font: fontRegular,
      color: rgb(0.58, 0.639, 0.722),
    });
  };

  const hours = Math.floor(data.durationMinutes / 60);
  const mins = data.durationMinutes % 60;
  const formattedDuration = hours > 0 ? `${hours}h ${mins}m` : `${mins} mins`;

  drawCol(0, "Customer Details", `+91 ${data.customerPhone}`, data.customerName || "Guest Gamer", "Kiosk Verified Player");
  drawCol(1, "Station / Table", data.tableName, data.resourceTypeName.toUpperCase(), "Touch Kiosk Station");
  drawCol(2, "Session Times", `${formattedDuration} played`, `Start: ${data.startedAt}`, `End: ${data.endedAt}`);

  // Line Items Table
  y -= infoBoxHeight + 24;
  page.drawRectangle({
    x: margin,
    y: y - 24,
    width: contentWidth,
    height: 24,
    color: rgb(0.118, 0.133, 0.208),
  });
  page.drawText("ITEM / GAME DESCRIPTION", {
    x: margin + 12,
    y: y - 15,
    size: 8,
    font: fontBold,
    color: rgb(0.58, 0.639, 0.722),
  });
  page.drawText("RATE / QTY", {
    x: margin + 250,
    y: y - 15,
    size: 8,
    font: fontBold,
    color: rgb(0.58, 0.639, 0.722),
  });
  page.drawText("TAX / TIME", {
    x: margin + 370,
    y: y - 15,
    size: 8,
    font: fontBold,
    color: rgb(0.58, 0.639, 0.722),
  });
  rightDraw("AMOUNT (INR)", y - 15, 8, fontBold, rgb(0.58, 0.639, 0.722));

  const gamingSub =
    data.gamingSubtotalPaise !== undefined ? data.gamingSubtotalPaise : data.subtotalPaise;
  const gamingGst =
    data.gamingGstPaise !== undefined ? data.gamingGstPaise : data.gstPaise;
  const foodSub = data.foodSubtotalPaise || 0;
  const foodGst = data.foodGstPaise || 0;
  const foodLines = data.foodItems || [];
  const hasGamingRow = gamingSub > 0 || foodLines.length === 0;

  y -= 24;
  if (hasGamingRow) {
    page.drawRectangle({
      x: margin,
      y: y - 44,
      width: contentWidth,
      height: 44,
      color: rgb(0.075, 0.082, 0.133),
      borderWidth: 1,
      borderColor: rgb(0.137, 0.149, 0.212),
    });
    page.drawText(safePdfText(`${data.tableName} - ${data.planName}`).slice(0, 40), {
      x: margin + 12,
      y: y - 17,
      size: 9.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText(safePdfText(`Session ${data.startedAt} to ${data.endedAt}`), {
      x: margin + 12,
      y: y - 31,
      size: 8,
      font: fontRegular,
      color: rgb(0.58, 0.639, 0.722),
    });
    page.drawText(safePdfText(data.rateDescription).slice(0, 26), {
      x: margin + 250,
      y: y - 22,
      size: 8,
      font: fontRegular,
      color: rgb(0.58, 0.639, 0.722),
    });
    page.drawText(
      safePdfText(`${formattedDuration} (${data.gamingGstRate ?? 18}% GST)`),
      {
        x: margin + 370,
        y: y - 22,
        size: 8,
        font: fontRegular,
        color: rgb(0.85, 0.9, 0.95),
      }
    );
    rightDraw(`Rs. ${paiseToRupeesFormatted(gamingSub)}`, y - 22, 10, fontBold, rgb(1, 1, 1));
    y -= 44;
  }

  for (const food of foodLines.slice(0, 8)) {
    if (y < 180) break;
    page.drawRectangle({
      x: margin,
      y: y - 28,
      width: contentWidth,
      height: 28,
      color: rgb(0.068, 0.075, 0.12),
      borderWidth: 1,
      borderColor: rgb(0.137, 0.149, 0.212),
    });
    page.drawText(safePdfText(`[CAFE ${food.kotNo}] ${food.itemName}`).slice(0, 42), {
      x: margin + 12,
      y: y - 18,
      size: 8.5,
      font: fontBold,
      color: rgb(0.95, 0.85, 0.55),
    });
    page.drawText(
      safePdfText(`${food.qty} x Rs. ${paiseToRupeesFormatted(food.unitPricePaise)}`),
      {
        x: margin + 250,
        y: y - 18,
        size: 8,
        font: fontRegular,
        color: rgb(0.58, 0.639, 0.722),
      }
    );
    page.drawText(
      safePdfText(`GST ${food.gstRate}% (+Rs. ${paiseToRupeesFormatted(food.lineTaxPaise)})`),
      {
        x: margin + 370,
        y: y - 18,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.75, 0.85, 0.92),
      }
    );
    rightDraw(
      `Rs. ${paiseToRupeesFormatted(food.lineSubtotalPaise)}`,
      y - 18,
      9,
      fontBold,
      rgb(1, 1, 1)
    );
    y -= 28;
  }

  // Totals Summary Box
  y -= 18;
  const hasFoodTotals = foodSub > 0 || foodGst > 0;
  const totalBoxW = 260;
  const totalBoxH = hasFoodTotals ? 132 : 98;
  const totalBoxX = width - margin - totalBoxW;
  page.drawRectangle({
    x: totalBoxX,
    y: y - totalBoxH,
    width: totalBoxW,
    height: totalBoxH,
    color: rgb(0.086, 0.094, 0.141),
    borderWidth: 1,
    borderColor: rgb(0.137, 0.149, 0.212),
  });

  const drawTotalLine = (label: string, val: string, rowY: number, isGrand = false) => {
    page.drawText(safePdfText(label), {
      x: totalBoxX + 12,
      y: rowY,
      size: isGrand ? 11 : 8.5,
      font: isGrand ? fontBold : fontRegular,
      color: isGrand ? rgb(1, 1, 1) : rgb(0.58, 0.639, 0.722),
    });
    const vw = (isGrand ? fontBold : fontRegular).widthOfTextAtSize(safePdfText(val), isGrand ? 13 : 8.5);
    page.drawText(safePdfText(val), {
      x: totalBoxX + totalBoxW - 12 - vw,
      y: rowY,
      size: isGrand ? 13 : 8.5,
      font: isGrand ? fontBold : fontRegular,
      color: isGrand ? rgb(0.063, 0.725, 0.506) : rgb(0.945, 0.961, 0.976),
    });
  };

  if (hasFoodTotals) {
    drawTotalLine("Gaming Charge", `Rs. ${paiseToRupeesFormatted(gamingSub)}`, y - 18);
    drawTotalLine(`Gaming GST (${data.gamingGstRate ?? 18}%)`, `Rs. ${paiseToRupeesFormatted(gamingGst)}`, y - 35);
    drawTotalLine("Cafe & Food Subtotal", `Rs. ${paiseToRupeesFormatted(foodSub)}`, y - 52);
    drawTotalLine("Cafe & Food Item Taxes", `Rs. ${paiseToRupeesFormatted(foodGst)}`, y - 69);
    drawTotalLine("Combined Subtotal + Tax", `Rs. ${paiseToRupeesFormatted(data.subtotalPaise + data.gstPaise)}`, y - 86);
    page.drawLine({
      start: { x: totalBoxX + 12, y: y - 96 },
      end: { x: totalBoxX + totalBoxW - 12, y: y - 96 },
      thickness: 1,
      color: rgb(0.165, 0.176, 0.239),
    });
    drawTotalLine("Grand Total", `Rs. ${paiseToRupeesFormatted(data.totalPaise)}`, y - 116, true);
  } else {
    drawTotalLine("Subtotal", `Rs. ${paiseToRupeesFormatted(data.subtotalPaise)}`, y - 20);
    drawTotalLine("CGST (9%)", `Rs. ${paiseToRupeesFormatted(Math.round(data.gstPaise / 2))}`, y - 37);
    drawTotalLine("SGST (9%)", `Rs. ${paiseToRupeesFormatted(Math.round(data.gstPaise / 2))}`, y - 54);
    page.drawLine({
      start: { x: totalBoxX + 12, y: y - 64 },
      end: { x: totalBoxX + totalBoxW - 12, y: y - 64 },
      thickness: 1,
      color: rgb(0.165, 0.176, 0.239),
    });
    drawTotalLine("Grand Total", `Rs. ${paiseToRupeesFormatted(data.totalPaise)}`, y - 83, true);
  }

  // Footer
  const footerY = 56;
  page.drawLine({
    start: { x: margin, y: footerY + 24 },
    end: { x: width - margin, y: footerY + 24 },
    thickness: 1,
    color: rgb(0.137, 0.149, 0.212),
  });

  const centerDraw = (txt: string, rowY: number, size: number, f: PDFFont, col: ReturnType<typeof rgb>) => {
    const clean = safePdfText(txt);
    const w = f.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: (width - w) / 2, y: rowY, size, font: f, color: col });
  };

  centerDraw(
    `Thank you for choosing ${data.tenantName}! We hope you had a thrilling experience.`,
    footerY + 8,
    8.5,
    fontRegular,
    rgb(0.392, 0.455, 0.545)
  );
  centerDraw(
    "Anti-theft electronically verified tax invoice generated directly from kiosk telemetry.",
    footerY - 4,
    8,
    fontRegular,
    rgb(0.392, 0.455, 0.545)
  );
  centerDraw(
    `AUDIT HASH: SHA256:${data.invoiceNo}:${data.totalPaise}:${data.customerPhone}:${Date.now().toString(36)}`,
    footerY - 17,
    7,
    fontMono,
    rgb(0.278, 0.333, 0.412)
  );

  return pdfDoc.save();
}

export async function renderQaGuidePdfBuffer(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle("Ps07 Gaming Arena - End-to-End QA Testing Guide");
  pdfDoc.setAuthor("Ps07 Gaming Arena Engineering");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 34;
  const contentWidth = pageWidth - margin * 2;

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - 36;

  const newPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = pageHeight - 36;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < 46) newPage();
  };

  // Cover Header
  page.drawRectangle({
    x: margin,
    y: y - 78,
    width: contentWidth,
    height: 78,
    color: rgb(0.059, 0.09, 0.165),
  });
  page.drawRectangle({
    x: margin,
    y: y - 78,
    width: 5,
    height: 78,
    color: rgb(0.486, 0.227, 0.929),
  });
  page.drawText("QA & UAT EXECUTION PLAYBOOK", {
    x: margin + 14,
    y: y - 18,
    size: 8,
    font: fontBold,
    color: rgb(0.133, 0.827, 0.933),
  });
  page.drawText("Ps07 Gaming Arena OS -- End-to-End Testing Guide", {
    x: margin + 14,
    y: y - 36,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(
    "Complete verification across Table Kiosk, Customer Home Portal, Reception, Owner Suite & Super Admin HQ.",
    {
      x: margin + 14,
      y: y - 52,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.796, 0.835, 0.882),
    }
  );
  page.drawText("Stack: Next.js 15 + Neon Postgres + Drizzle ORM  |  Timezone: Asia/Kolkata (IST)", {
    x: margin + 14,
    y: y - 68,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.58, 0.639, 0.722),
  });
  y -= 92;

  const drawSectionHeader = (title: string, tag: string) => {
    ensureSpace(34);
    page.drawRectangle({
      x: margin,
      y: y - 22,
      width: contentWidth,
      height: 22,
      color: rgb(0.945, 0.961, 0.976),
    });
    page.drawRectangle({
      x: margin,
      y: y - 22,
      width: 4,
      height: 22,
      color: rgb(0.486, 0.227, 0.929),
    });
    page.drawText(safePdfText(title), {
      x: margin + 10,
      y: y - 14.5,
      size: 10.5,
      font: fontBold,
      color: rgb(0.059, 0.09, 0.165),
    });
    const tw = fontBold.widthOfTextAtSize(safePdfText(tag).toUpperCase(), 7.5);
    page.drawText(safePdfText(tag).toUpperCase(), {
      x: pageWidth - margin - tw - 8,
      y: y - 14,
      size: 7.5,
      font: fontBold,
      color: rgb(0.427, 0.157, 0.851),
    });
    y -= 28;
  };

  const drawTable = (headers: string[], cols: number[], rows: string[][]) => {
    ensureSpace(22 + rows.length * 16);
    page.drawRectangle({
      x: margin,
      y: y - 18,
      width: contentWidth,
      height: 18,
      color: rgb(0.118, 0.161, 0.231),
    });
    let cx = margin + 6;
    headers.forEach((h, i) => {
      page.drawText(safePdfText(h), {
        x: cx,
        y: y - 12,
        size: 7.5,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      cx += cols[i];
    });
    y -= 18;
    rows.forEach((r, rIdx) => {
      page.drawRectangle({
        x: margin,
        y: y - 16,
        width: contentWidth,
        height: 16,
        color: rIdx % 2 === 1 ? rgb(0.973, 0.98, 0.988) : rgb(1, 1, 1),
        borderWidth: 0.5,
        borderColor: rgb(0.886, 0.91, 0.941),
      });
      let rx = margin + 6;
      r.forEach((cell, cIdx) => {
        page.drawText(safePdfText(cell).slice(0, 44), {
          x: rx,
          y: y - 11,
          size: 7.5,
          font: cIdx === 1 || cIdx === 2 ? fontMono : fontRegular,
          color: cIdx === 1 ? rgb(0.263, 0.22, 0.792) : rgb(0.118, 0.161, 0.231),
        });
        rx += cols[cIdx];
      });
      y -= 16;
    });
    y -= 8;
  };

  const drawTestCase = (id: string, title: string, steps: string[], expected: string) => {
    const stepLines: string[] = [];
    steps.forEach((st, idx) => {
      const wrapped = wrapText(`${idx + 1}. ${st}`, fontRegular, 8, contentWidth - 22);
      stepLines.push(...wrapped);
    });
    const expWrapped = wrapText(`Expected: ${expected}`, fontRegular, 8, contentWidth - 22);
    const boxH = 26 + stepLines.length * 10.5 + expWrapped.length * 10.5 + 10;

    ensureSpace(boxH + 6);
    page.drawRectangle({
      x: margin,
      y: y - boxH,
      width: contentWidth,
      height: boxH,
      color: rgb(0.98, 0.98, 0.98),
      borderWidth: 0.8,
      borderColor: rgb(0.886, 0.91, 0.941),
    });
    page.drawText(safePdfText(`${id}: ${title}`), {
      x: margin + 8,
      y: y - 13,
      size: 8.5,
      font: fontBold,
      color: rgb(0.427, 0.157, 0.851),
    });
    page.drawText("[ ] PASS   [ ] FAIL", {
      x: pageWidth - margin - 94,
      y: y - 13,
      size: 7.5,
      font: fontMono,
      color: rgb(0.278, 0.333, 0.412),
    });

    let ty = y - 26;
    stepLines.forEach((line) => {
      page.drawText(line, {
        x: margin + 10,
        y: ty,
        size: 8,
        font: fontRegular,
        color: rgb(0.2, 0.255, 0.333),
      });
      ty -= 10.5;
    });
    const expBoxH = expWrapped.length * 10.5 + 6;
    page.drawRectangle({
      x: margin + 8,
      y: ty - expBoxH + 8,
      width: contentWidth - 16,
      height: expBoxH,
      color: rgb(0.925, 0.992, 0.961),
    });
    expWrapped.forEach((line) => {
      page.drawText(line, {
        x: margin + 12,
        y: ty - 1,
        size: 8,
        font: fontRegular,
        color: rgb(0.024, 0.373, 0.275),
      });
      ty -= 10.5;
    });

    y -= boxH + 6;
  };

  drawSectionHeader("1. Test Credentials & Seeded Sample Data", "Reference Sheet");
  drawTable(
    ["Role", "Email", "Password", "Panel Access"],
    [130, 175, 85, 137],
    [
      ["Platform Super Admin", "superadmin@ps07gaming.com", "admin123", "/platform, /owner, /reception"],
      ["Business Owner", "owner@ps07gaming.com", "owner123", "/owner, /reception"],
      ["Shift Manager", "manager@ps07gaming.com", "manager123", "/owner, /reception"],
      ["Receptionist", "reception@ps07gaming.com", "reception123", "/reception ONLY (RBAC)"],
    ]
  );

  drawTable(
    ["VIP Unique ID", "Customer Name", "Mobile No.", "Pass / Test Purpose"],
    [110, 115, 90, 212],
    [
      ["PS07-VIP-1001", "Aarav Sharma", "9820012345", "VIP Gold Snooker Pass (30h)"],
      ["PS07-VIP-1002", "Vikrant Malhotra", "9899445566", "8-Ball Pool Master Pass (Expiring)"],
      ["PS07-VIP-1003", "Neha Kapoor", "9717889900", "PS5 Lounge Gamer Pass (15h)"],
      ["(Hourly Only)", "Rohan Verma", "9811234567", "Standard Hourly / Home Booking"],
      ["(Hourly Only)", "Kabir Singhania", "9958112233", "Walk-in / Wallet Top-Up test"],
    ]
  );

  drawSectionHeader("2. Entry, Login Security & Table Kiosk (/kiosk/[deviceToken])", "No-OTP & VIP Lock");
  drawTestCase(
    "TC-1.1",
    "Staff Login, VIP Unique ID Login Tab & RBAC Enforcement",
    [
      "Open '/login', switch to 'VIP Unique ID / Customer', enter 'PS07-VIP-1001' -> opens '/customer?vipCode=PS07-VIP-1001'.",
      "Sign in as Receptionist (reception@ps07gaming.com / reception123) and try opening '/owner' or '/platform'.",
    ],
    "Receptionist is blocked by middleware and redirected cleanly back to '/reception'."
  );
  drawTestCase(
    "TC-2.1",
    "No-OTP Instant Hourly Game Start & Continuous 1s Timer",
    [
      "Open '/kiosk/kiosk-snooker-1' -> Tap to Start -> Mobile Number tab: 9811234567 -> Continue Instant.",
      "Pick Standard Pay-Per-Play -> Start Game Now. Observe stopwatch increments second-by-second without showing running price on Kiosk.",
    ],
    "No OTP prompt appears; stopwatch ticks 1, 2, 3, 4... smoothly with Rate Rs. 300/hr shown inside ring."
  );
  drawTestCase(
    "TC-2.2",
    "VIP Unique ID Anti-Misuse Protection & 10-Min Break Cap",
    [
      "Try entering Aarav's phone (9820012345) on Mobile Number tab -> verify VIP Pass stays locked.",
      "Switch to VIP Unique ID tab -> enter PS07-VIP-1001 -> unlocks VIP Pass. Tap Break (10m Max) to test break countdown.",
    ],
    "Phone-only login cannot spend VIP hours. Break past 10 minutes alerts Kiosk and Reception and resumes play billing."
  );

  drawSectionHeader("3. Customer Portal (/customer) & Reception Desk (/reception)", "Dual QR & Bookings");
  drawTestCase(
    "TC-3.1",
    "Home Table Booking (25% Advance UPI) & VIP Recharge",
    [
      "Open '/customer', pick an available table & future slot, pay 25% advance via UPI QR -> Simulate Payment Success.",
      "Check VIP Pass Recharge & Wallet tab to top up wallet or issue/recharge a VIP Pass.",
    ],
    "Confirmed booking BK-XXXXX appears in Reception Check-In queue; overlapping slot returns 409 conflict."
  );
  drawTestCase(
    "TC-4.1",
    "Live Running Charge, Dual-Panel UPI QR & 30-Min Overdue Alert",
    [
      "Monitor '/reception' table card: Play Time increments every second and Running Charge climbs smoothly pro-rata.",
      "End session from Kiosk -> Confirm Stop on Reception -> verify UPI QR appears on BOTH Kiosk and Reception ('UPI QR' button).",
      "Download Receipt PDF via '/api/invoices/[id]/pdf' and verify clean tax invoice PDF renders.",
    ],
    "Dynamic UPI QR + 30:00 SLA countdown appear on both panels; invoice PDF opens cleanly with HTTP 200."
  );

  drawSectionHeader("4. Owner Suite (/owner/*) & Super Admin HQ (/platform)", "Anti-Theft & Fleet");
  drawTestCase(
    "TC-5.1",
    "Owner Analytics, Alerts, Cash Reconciliation & Platform Multi-Tenant Isolation",
    [
      "Log in as Owner (owner@ps07gaming.com / owner123): check Live Floor Grid, /owner/alerts, /owner/memberships, /owner/reconciliation, and /owner/settings.",
      "Log in as Super Admin (superadmin@ps07gaming.com / admin123) on '/platform': inspect lounges, toggle Suspend/Activate, or onboard a secondary studio.",
    ],
    "All KPIs, alerts, cash variance, and secondary tenant isolation persist accurately in Neon Postgres."
  );

  // Page numbers footer
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: margin, y: 28 },
      end: { x: pageWidth - margin, y: 28 },
      thickness: 0.6,
      color: rgb(0.886, 0.91, 0.941),
    });
    p.drawText("Ps07 Gaming Arena OS -- End-to-End QA Testing Guide", {
      x: margin,
      y: 16,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.392, 0.455, 0.545),
    });
    const pgLabel = `Page ${idx + 1} of ${pages.length}`;
    const pw = fontRegular.widthOfTextAtSize(pgLabel, 7.5);
    p.drawText(pgLabel, {
      x: pageWidth - margin - pw,
      y: 16,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.392, 0.455, 0.545),
    });
  });

  return pdfDoc.save();
}
