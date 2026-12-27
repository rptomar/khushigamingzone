import crypto from "crypto";
import { env } from "@/lib/validation/env";

export interface UploadOptions {
  folder: string;
  filename: string;
  contentType?: string;
}

export interface UploadResult {
  url: string;
  publicId: string;
  format?: string;
  bytes?: number;
}

export interface IStorageProvider {
  uploadBuffer(buffer: Buffer, options: UploadOptions): Promise<UploadResult>;
  getSignedUploadParams(folder: string): { timestamp: number; signature: string; apiKey: string; cloudName: string };
}

export class MockStorageProvider implements IStorageProvider {
  async uploadBuffer(buffer: Buffer, options: UploadOptions): Promise<UploadResult> {
    const publicId = `${options.folder}/${options.filename.replace(/\.[^/.]+$/, "")}_${Date.now()}`;
    if (options.contentType?.startsWith("image/") && buffer.length <= 512 * 1024) {
      const dataUrl = `data:${options.contentType};base64,${buffer.toString("base64")}`;
      return {
        url: dataUrl,
        publicId,
        format: options.contentType.split("/")[1] || "png",
        bytes: buffer.length,
      };
    }

    const url = `https://res.cloudinary.com/ps07-gaming-demo/image/upload/v1700000000/${publicId}.pdf`;
    
    console.log(`[STORAGE MOCK] Uploaded ${buffer.length} bytes to ${url}`);
    
    return {
      url,
      publicId,
      format: "pdf",
      bytes: buffer.length,
    };
  }

  getSignedUploadParams(folder: string) {
    const timestamp = Math.round(new Date().getTime() / 1000);
    const signature = crypto
      .createHash("sha1")
      .update(`folder=${folder}&timestamp=${timestamp}mock_secret`)
      .digest("hex");

    return {
      timestamp,
      signature,
      apiKey: "mock_api_key",
      cloudName: "ps07-gaming-demo",
    };
  }
}

export class CloudinaryStorageProvider implements IStorageProvider {
  private cloudName: string;
  private apiKey: string;
  private apiSecret: string;

  constructor() {
    this.cloudName = (process.env.CLOUDINARY_CLOUD_NAME || env.CLOUDINARY_CLOUD_NAME || "").trim();
    this.apiKey = (process.env.CLOUDINARY_API_KEY || env.CLOUDINARY_API_KEY || "").trim();
    this.apiSecret = (process.env.CLOUDINARY_API_SECRET || env.CLOUDINARY_API_SECRET || "").trim();
  }

  private hasRealCredentials(): boolean {
    return Boolean(
      this.cloudName &&
        this.cloudName !== "demo" &&
        this.apiKey &&
        this.apiKey !== "123456789012345" &&
        this.apiSecret &&
        !this.apiSecret.startsWith("mock_")
    );
  }

  async uploadBuffer(buffer: Buffer, options: UploadOptions): Promise<UploadResult> {
    if (!this.hasRealCredentials()) {
      const mock = new MockStorageProvider();
      return mock.uploadBuffer(buffer, options);
    }

    const timestamp = Math.round(Date.now() / 1000);
    const cleanBaseName = options.filename
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 64) || "upload";
    const publicId = `${cleanBaseName}_${timestamp}`;
    const cleanFolder = options.folder.replace(/[^a-zA-Z0-9/_-]/g, "");

    // Cloudinary requires alphabetical order of signed parameters
    const paramsToSign = `folder=${cleanFolder}&public_id=${publicId}&timestamp=${timestamp}`;
    const signature = crypto
      .createHash("sha1")
      .update(paramsToSign + this.apiSecret)
      .digest("hex");

    const formData = new FormData();
    formData.append(
      "file",
      new Blob([new Uint8Array(buffer)], { type: options.contentType || "application/octet-stream" }),
      options.filename
    );
    formData.append("api_key", this.apiKey);
    formData.append("timestamp", timestamp.toString());
    formData.append("signature", signature);
    formData.append("folder", cleanFolder);
    formData.append("public_id", publicId);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${this.cloudName}/auto/upload`, {
      method: "POST",
      body: formData,
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody?.error?.message || `Cloudinary HTTP ${res.status}`;
      console.error("Cloudinary upload rejected:", msg);
      throw new Error(`Cloudinary upload failed: ${msg}`);
    }

    const data = await res.json();
    return {
      url: data.secure_url || data.url,
      publicId: data.public_id,
      format: data.format,
      bytes: data.bytes,
    };
  }

  getSignedUploadParams(folder: string) {
    const timestamp = Math.round(new Date().getTime() / 1000);
    const signature = crypto
      .createHash("sha1")
      .update(`folder=${folder}&timestamp=${timestamp}${this.apiSecret}`)
      .digest("hex");

    return {
      timestamp,
      signature,
      apiKey: this.apiKey,
      cloudName: this.cloudName,
    };
  }
}

export function getStorageProvider(): IStorageProvider {
  return new CloudinaryStorageProvider();
}

