import { NextRequest, NextResponse } from "next/server";
import { getStorageProvider } from "@/lib/providers/storage";
import { requireAuthSession } from "@/lib/auth/session";

export const runtime = "nodejs";

const ALLOWED_FOLDERS = new Set(["logos", "food-items", "avatars", "invoices", "general"]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthSession();
    if (auth.errorResponse) return auth.errorResponse;

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const rawFolder = ((formData.get("folder") as string) || "avatars").trim();
    const folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : "general";

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "Image must be 5 MB or smaller" }, { status: 400 });
    }
    if (
      file.type &&
      !file.type.startsWith("image/") &&
      file.type !== "application/pdf"
    ) {
      return NextResponse.json(
        { error: "Only image files (PNG, JPG, WebP, SVG) or PDFs are allowed" },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const storage = getStorageProvider();
    const result = await storage.uploadBuffer(buffer, {
      folder: `${auth.tenantId}/${folder}`,
      filename: file.name || "asset",
      contentType: file.type || "image/png",
    });

    return NextResponse.json(result);
  } catch (err: any) {
    console.error("Upload route error:", err);
    return NextResponse.json(
      { error: err.message || "Upload failed", details: err.message },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(req.url);
  const rawFolder = (searchParams.get("folder") || "general").trim();
  const folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : "general";
  const storage = getStorageProvider();
  const signedParams = storage.getSignedUploadParams(`${auth.tenantId}/${folder}`);
  return NextResponse.json(signedParams);
}

