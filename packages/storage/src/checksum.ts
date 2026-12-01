import { createHash } from "node:crypto";

export function sha256Hex(data: Buffer | Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** AWS SDK ChecksumSHA256 field (standard base64 of raw digest). */
export function sha256Base64(data: Buffer | Uint8Array | string): string {
  return createHash("sha256").update(data).digest("base64");
}

export async function sha256HexFromStream(
  body: AsyncIterable<Uint8Array | Buffer | string> | NodeJS.ReadableStream,
): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}