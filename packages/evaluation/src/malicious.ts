import { deflateRawSync, crc32 } from "node:zlib";

const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_EOCD = 0x06054b50;
const MAX_UNCOMPRESSED = 2_000_000;
const MAX_OVERSIZED_CHARS = 200_000;

function u16(n: number): Buffer {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(n, 0);
  return buf;
}

function u32(n: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(n >>> 0, 0);
  return buf;
}

/**
 * Build a small high-ratio zip in memory for parser limit tests.
 * The payload is zeros. The function refuses sizes that could fill a disk.
 * Callers write the buffer to a temp path and delete it. Do not commit the zip.
 */
export function buildZipBomb(uncompressedBytes = 1_000_000): Buffer {
  if (!Number.isInteger(uncompressedBytes) || uncompressedBytes < 1024 || uncompressedBytes > MAX_UNCOMPRESSED) {
    throw new Error("fixture zip size is outside the safe cap");
  }
  const payload = Buffer.alloc(uncompressedBytes, 0);
  const compressed = deflateRawSync(payload, { level: 9 });
  const name = Buffer.from("zeros.bin");
  const checksum = crc32(payload) >>> 0;
  const local = Buffer.concat([
    u32(ZIP_LOCAL),
    u16(20),
    u16(0),
    u16(8),
    u16(0),
    u16(0),
    u32(checksum),
    u32(compressed.length),
    u32(uncompressedBytes),
    u16(name.length),
    u16(0),
    name,
    compressed,
  ]);
  const central = Buffer.concat([
    u32(ZIP_CENTRAL),
    u16(20),
    u16(20),
    u16(0),
    u16(8),
    u16(0),
    u16(0),
    u32(checksum),
    u32(compressed.length),
    u32(uncompressedBytes),
    u16(name.length),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(0),
    u32(0),
    name,
  ]);
  const eocd = Buffer.concat([
    u32(ZIP_EOCD),
    u16(0),
    u16(0),
    u16(1),
    u16(1),
    u32(central.length),
    u32(local.length),
    u16(0),
  ]);
  return Buffer.concat([local, central, eocd]);
}

/** Return a long string for the text-size limit test. Nothing is written to disk. */
export function oversizedText(chars = 20_000): string {
  if (!Number.isInteger(chars) || chars < 1 || chars > MAX_OVERSIZED_CHARS) {
    throw new Error("oversized text request is outside the fixture cap");
  }
  return "x".repeat(chars);
}
