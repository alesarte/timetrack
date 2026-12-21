import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";

/**
 * Receipt file storage.
 * Production: private Azure Blob container, reached with the app's managed identity
 * (no storage keys exist). Development: a local folder ignored by git.
 */

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

import { detectFileType, safeFileName } from "./storage-detect";
export { detectFileType, safeFileName };

const containerUrl = process.env.RECEIPTS_CONTAINER_URL;
const localDir = path.join(process.cwd(), ".data", "receipts");

async function container() {
  const { ContainerClient } = await import("@azure/storage-blob");
  const { DefaultAzureCredential } = await import("@azure/identity");
  return new ContainerClient(containerUrl!, new DefaultAzureCredential());
}

/** Validates and stores a receipt. Returns the stored path and detected type. */
export async function saveReceipt(file: File): Promise<{ blobPath: string; contentType: string; fileName: string }> {
  if (file.size === 0) throw new Error("The receipt file is empty.");
  if (file.size > MAX_RECEIPT_BYTES) throw new Error("Receipts can be at most 10 MB.");
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = detectFileType(buf);
  if (!kind) throw new Error("Receipts must be a PDF or an image (JPG, PNG, GIF, WEBP or HEIC).");

  const now = new Date();
  const blobPath = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${kind.ext}`;
  if (process.env.NODE_ENV === "production" && !containerUrl) throw new Error("Receipt storage is not configured.");
  if (containerUrl) {
    const c = await container();
    await c.getBlockBlobClient(blobPath).uploadData(buf, { blobHTTPHeaders: { blobContentType: kind.type } });
  } else {
    const full = path.join(localDir, blobPath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, buf);
  }
  return { blobPath, contentType: kind.type, fileName: safeFileName(file.name) };
}

export async function readReceipt(blobPath: string): Promise<Buffer> {
  if (!/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.\w{3,4}$/.test(blobPath)) throw new Error("Bad receipt path");
  if (containerUrl) {
    const c = await container();
    return c.getBlockBlobClient(blobPath).downloadToBuffer();
  }
  return readFile(path.join(localDir, blobPath));
}

/**
 * Removing a receipt from an expense keeps the file: blob versioning and soft
 * delete already protect it in production, and in development we simply delete.
 */
export async function deleteReceipt(blobPath: string) {
  if (containerUrl) {
    const c = await container();
    await c.getBlockBlobClient(blobPath).deleteIfExists();
  } else {
    await unlink(path.join(localDir, blobPath)).catch(() => {});
  }
}
