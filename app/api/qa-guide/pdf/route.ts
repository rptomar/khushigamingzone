import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import React from "react";
import { QaTestingGuideDocument } from "@/lib/pdf/qa-guide-template";

export const runtime = "nodejs";

export async function GET() {
  try {
    const buffer = await renderToBuffer(React.createElement(QaTestingGuideDocument) as any);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="Ps07_Gaming_Arena_E2E_Testing_Guide.pdf"',
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to generate QA testing guide PDF" },
      { status: 500 }
    );
  }
}
