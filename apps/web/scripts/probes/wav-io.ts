/**
 * 16-bit mono 16 kHz PCM WAV read/write for the browser-parity probes. Kept apart from the probes themselves so importing
 * them does not run their main().
 */
import { readFileSync, writeFileSync } from "node:fs";

export const PARITY_SR = 16_000;

/** Reads a 16-bit mono 16 kHz PCM WAV and returns the raw samples. Rejects anything else. */
export function readPcm16Wav(path: string): Int16Array {
  const b = readFileSync(path);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error(`not a WAV: ${path}`);
  let off = 12;
  let fmtOk = false;
  while (off + 8 <= b.length) {
    const id = b.toString("ascii", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "fmt ") {
      const format = b.readUInt16LE(off + 8);
      const channels = b.readUInt16LE(off + 10);
      const rate = b.readUInt32LE(off + 12);
      const bits = b.readUInt16LE(off + 22);
      if (!((format === 1 || format === 0xfffe) && channels === 1 && rate === PARITY_SR && bits === 16)) {
        throw new Error(`need 16-bit mono 16 kHz PCM, got format ${format} ch ${channels} rate ${rate} bits ${bits}`);
      }
      fmtOk = true;
    }
    if (id === "data") {
      if (!fmtOk) throw new Error("data before fmt");
      const n = Math.floor(size / 2);
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(off + 8 + 2 * i);
      return out;
    }
    off += 8 + size + (size & 1);
  }
  throw new Error(`no data chunk in ${path}`);
}

/** Writes 16-bit mono 16 kHz PCM WAV. */
export function writePcm16Wav(path: string, pcm: Int16Array): void {
  const data = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) data.writeInt16LE(pcm[i]!, 2 * i);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(PARITY_SR, 24);
  header.writeUInt32LE(PARITY_SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
}
