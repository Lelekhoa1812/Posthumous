import { describe, expect, it } from "vitest";
import { isAllowedUploadType, uploadTypeProblem } from "../../src/upload-types";

const bytes = (...parts: Array<string | number[]>) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...Buffer.from(p, "latin1")] : p)));

const jpeg = bytes([0xff, 0xd8, 0xff, 0xe0], "0000JFIF");
const png = bytes([0x89], "PNG\r\n", [0x1a, 0x0a]);
const wav = bytes("RIFF", [0, 0, 0, 0], "WAVEfmt ");
const mp4 = bytes([0, 0, 0, 0x20], "ftypisom");
const pdf = bytes("%PDF-1.7\n");
const docx = bytes("PK", [0x03, 0x04], "0000");
const exe = bytes("MZ", [0x90, 0x00]);
const elf = bytes([0x7f], "ELF", [2, 1, 1]);
const script = bytes("#!/bin/sh\nrm -rf /\n");
const text = new TextEncoder().encode("Chuyện mẹ kể về mùa lụt ở Huế.\n");

describe("uploaded file types", () => {
  it("accepts a file whose first bytes match the declared type", () => {
    for (const [mime, head] of [
      ["image/jpeg", jpeg], ["image/png", png], ["audio/wav", wav], ["audio/x-wav", wav], ["video/mp4", mp4],
      ["audio/mp4", mp4], ["application/pdf", pdf], ["text/plain", text],
      ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", docx],
    ] as const) {
      expect(uploadTypeProblem(mime, head), mime).toBeNull();
    }
  });

  it("refuses a file that is not what it says it is", () => {
    expect(uploadTypeProblem("image/jpeg", png)).toBe("type_mismatch");
    expect(uploadTypeProblem("audio/wav", pdf)).toBe("type_mismatch");
    expect(uploadTypeProblem("application/pdf", jpeg)).toBe("type_mismatch");
    expect(uploadTypeProblem("text/plain", jpeg)).toBe("type_mismatch");
    expect(uploadTypeProblem("image/png", new Uint8Array(0))).toBe("type_mismatch");
  });

  it("refuses programs and scripts whatever they are called", () => {
    for (const head of [exe, elf, script]) {
      for (const mime of ["text/plain", "image/jpeg", "application/pdf"]) {
        expect(uploadTypeProblem(mime, head)).toBe("executable");
      }
    }
  });

  it("allows only listed types, so active content such as SVG or HTML is refused", () => {
    expect(isAllowedUploadType("image/jpeg")).toBe(true);
    expect(isAllowedUploadType("AUDIO/MPEG")).toBe(true);
    expect(isAllowedUploadType("text/plain; charset=utf-8")).toBe(true);
    for (const mime of ["image/svg+xml", "text/html", "application/javascript", "application/x-msdownload", "application/octet-stream", ""]) {
      expect(isAllowedUploadType(mime), mime).toBe(false);
      expect(uploadTypeProblem(mime, text), mime).toBe("type_not_allowed");
    }
  });
});
