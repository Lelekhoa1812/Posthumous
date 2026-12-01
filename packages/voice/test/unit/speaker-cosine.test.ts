import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VoiceError } from "../../src/errors";
import { cosine, l2normalize, resolveSpeakerModel, sha256Hex, subjectCentroid } from "../../src/speaker-onnx";

describe("cosine", () => {
  it("scores 1 for the same direction and 0 for an orthogonal pair", () => {
    expect(cosine([1, 0, 0], [2, 0, 0])).toBeCloseTo(1, 12);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0, 12);
    expect(cosine([0, 0], [1, 0])).toBe(0);
  });

  it("builds the bench centroid from the mean of unit vectors", () => {
    const a = l2normalize([1, 0]);
    const b = l2normalize([0, 1]);
    const centre = subjectCentroid([a, b]);
    expect(centre[0]).toBeCloseTo(Math.SQRT1_2, 12);
    expect(centre[1]).toBeCloseTo(Math.SQRT1_2, 12);
    expect(cosine(a, centre)).toBeCloseTo(Math.SQRT1_2, 12);
  });
});

describe("resolveSpeakerModel", () => {
  it("accepts a file whose sha256 matches and refuses a mismatch", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "speaker-model-"));
    const file = path.join(dir, "tiny.onnx");
    const bytes = Buffer.from("not-a-real-model");
    await writeFile(file, bytes);
    const hash = sha256Hex(bytes);
    await expect(resolveSpeakerModel({ path: file, sha256: hash })).resolves.toBe(file);
    await expect(resolveSpeakerModel({ path: file, sha256: "0".repeat(64) })).rejects.toBeInstanceOf(VoiceError);
    await expect(resolveSpeakerModel({})).rejects.toMatchObject({ code: "not_configured" });
  });
});
