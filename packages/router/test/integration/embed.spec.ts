import { describe, expect, it } from "vitest";
import { embed, rerank } from "../../src/embed";
import { MemoryStateStore } from "../../src/state/memory";

const env = { ...process.env } as Record<string, string>;
const live = process.env.ROUTER_LIVE_SMOKE === "1";
const describeLive = live ? describe : describe.skip;

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const MELB = "I arrived in Melbourne on 14 February 1979.";
const HUE = "I was born in Hue in 1948.";
const QUERY = "When did she arrive in Melbourne?";
const VI = "Tôi đến Melbourne vào ngày 14 tháng 2 năm 1979.";

describeLive("live NIM embed and rerank", () => {
  const deps = { store: new MemoryStateStore(), env };
  const models = ["nim-nemotron-3.5-embed-1b-2048", "nim-nemotron-3.5-embed-8b-2048"] as const;

  for (const modelId of models) {
    it(`embed ${modelId} passage and query`, async () => {
      const passage = await embed(deps, {
        modelId,
        inputs: [MELB, HUE, VI],
        inputType: "passage",
      });
      expect(passage.vectors).toHaveLength(3);
      for (const v of passage.vectors) {
        expect(v).toHaveLength(2048);
        expect(v.every(Number.isFinite)).toBe(true);
      }

      const query = await embed(deps, {
        modelId,
        inputs: [QUERY],
        inputType: "query",
      });
      expect(query.vectors[0]).toHaveLength(2048);

      const q = query.vectors[0]!;
      const melb = passage.vectors[0]!;
      const hue = passage.vectors[1]!;
      expect(cosine(q, melb)).toBeGreaterThan(cosine(q, hue));

      // eslint-disable-next-line no-console
      console.log(
        JSON.stringify({
          modelId,
          passageMs: passage.elapsedMs,
          queryMs: query.elapsedMs,
          cosineMelb: cosine(q, melb),
          cosineHue: cosine(q, hue),
        }),
      );
    });
  }

  it("rerank ranks Melbourne passage first", async () => {
    const t0 = Date.now();
    const out = await rerank(deps, {
      query: QUERY,
      passages: [HUE, MELB],
    });
    expect(out.rankings[0]?.index).toBe(1);
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ rerankMs: out.elapsedMs, rankings: out.rankings, wallMs: Date.now() - t0 }));
  });
});