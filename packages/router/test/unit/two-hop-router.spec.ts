import { describe, expect, it } from "vitest";
import { routeTwoHop, type TwoHopRouterOutput, type ResolveTwoHop } from "../../src/two-hop-router";

function resolveTwoHop(behaviour: ResolveTwoHop): ResolveTwoHop {
  return behaviour;
}

describe("routeTwoHop", () => {
  const input: Parameters<typeof routeTwoHop>[0] = {
    question: { requestId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", question: "Who is Borman's spouse?", locale: "en" },
    deadlineMs: 5_000,
  };

  it("returns both hops, the person, and the final answer when resolution succeeds", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({
      first: { unitId: "u1", excerpt: "Borman", matchedBy: "name", confidence: 0.95, person: { personId: "p1", name: "Frank Borman", relationship: "spouse", confidence: 0.97 } },
      second: { unitId: "u2", excerpt: "Married to Susan Bugbee", matchedBy: "relation", confidence: 0.9 },
      pack: { finalAnswer: "Frank Borman's spouse is Susan Bugbee.", units: [{ unitId: "u2", text: "Married to Susan Bugbee", hop: "second" }] },
    })));

    expect(r.trap).toBeNull();
    expect(r.person).toMatchObject({ personId: "p1", name: "Frank Borman", relationship: "spouse", confidence: 0.97 });
    expect(r.hops).toEqual([
      { part: 0, unitId: "u1", excerpt: "Borman", matchedBy: "name", confidence: 0.95 },
      { part: 1, unitId: "u2", excerpt: "Married to Susan Bugbee", matchedBy: "relation", confidence: 0.9 },
    ]);
    expect(r.secondQuestion).toBeNull();
    expect(r.finalAnswer).toBe("Frank Borman's spouse is Susan Bugbee.");
  });

  it("traps with part 0 when the input is invalid", async () => {
    const r = await routeTwoHop({ question: { requestId: "not-a-uuid", question: "", locale: "en" } }, resolveTwoHop(async () => ({ first: { unitId: null, excerpt: null, matchedBy: null }, second: null })));

    expect(r.trap).toMatchObject({ kind: "no_person", part: 0 });
    expect(r.finalAnswer).toBeNull();
    expect(r.secondQuestion).toBeNull();
  });

  it("traps with part 0 when resolution throws", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => { throw new Error("pipeline down"); }));

    expect(r.trap).toMatchObject({ kind: "no_person", part: 0, reason: "pipeline down" });
    expect(r.person.name).toBeNull();
    expect(r.hops).toEqual([]);
  });

  it("passes through a pipeline trap unchanged", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({ first: { unitId: null, excerpt: null, matchedBy: null }, second: null, trap: { kind: "ambiguous_person", reason: "two Bormans", part: 0 } })));

    expect(r.trap).toMatchObject({ kind: "ambiguous_person", reason: "two Bormans", part: 0 });
    expect(r.finalAnswer).toBeNull();
  });

  it("traps with part 1 when the first hop resolves but no person is found", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({ first: { unitId: null, excerpt: null, matchedBy: null }, second: null })));

    expect(r.trap).toMatchObject({ kind: "no_person", part: 1, reason: "The first part of the question did not identify a person." });
    expect(r.finalAnswer).toBeNull();
  });

  it("traps with part 1 when the first hop resolves a person but the second hop is null", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({
      first: { unitId: "u1", excerpt: "Borman", matchedBy: "name", confidence: 0.95, person: { personId: "p1", name: "Frank Borman", relationship: "spouse", confidence: 0.97 } },
      second: null,
    })));

    expect(r.trap).toMatchObject({ kind: "no_person", part: 1, reason: "No line about the resolved person could be found for the second part." });
    expect(r.person).toMatchObject({ personId: "p1", name: "Frank Borman", relationship: "spouse", confidence: 0.97 });
    expect(r.finalAnswer).toBeNull();
    expect(r.secondQuestion).toBeNull();
    expect(r.hops).toEqual([]);
  });

  it("defaults missing confidence fields to undefined", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({
      first: { unitId: "u1", excerpt: "Borman", matchedBy: "name", person: { personId: "p1", name: "Frank Borman", relationship: "spouse" } },
      second: { unitId: "u2", excerpt: "line", matchedBy: "relation" },
      pack: { finalAnswer: "ok" },
    })));

    expect(r.person.confidence).toBeUndefined();
    expect(r.hops[0]!.confidence).toBeUndefined();
    expect(r.hops[1]!.confidence).toBeUndefined();
    expect(r.finalAnswer).toBe("ok");
  });

  it("uses null matchedBy for missing matchedBy", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({
      first: { unitId: "u1", excerpt: "Borman", matchedBy: undefined },
      second: { unitId: "u2", excerpt: "line", matchedBy: undefined },
      pack: { finalAnswer: "ok" },
    })));

    expect(r.hops[0]!.matchedBy).toBeNull();
    expect(r.hops[1]!.matchedBy).toBeNull();
  });

  it("propagates the abort signal and deadline to the resolver", async () => {
    const ac = new AbortController();
    let seenDeadline: number | undefined;
    let seenSignal: AbortSignal | undefined;
    const r = await routeTwoHop({ ...input, deadlineMs: 700, signal: ac.signal }, resolveTwoHop(async ({ deadlineMs, signal }) => {
      seenDeadline = deadlineMs;
      seenSignal = signal;
      return { first: { unitId: null, excerpt: null, matchedBy: null }, second: null };
    }));

    expect(seenDeadline).toBe(700);
    expect(seenSignal).toBe(ac.signal);
    expect(r.trap).toMatchObject({ kind: "no_person", part: 1 });
  });

  it("produces a complete output shape with null trap on success", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({
      first: { unitId: "u1", excerpt: "Borman", matchedBy: "name", confidence: 0.9, person: { personId: "p1", name: "Frank Borman", relationship: "spouse", confidence: 0.99 } },
      second: { unitId: "u2", excerpt: "line", matchedBy: "relation", confidence: 0.88 },
      pack: { finalAnswer: "answer", units: [{ unitId: "u2", text: "line", hop: "second" }] },
    })));

    const out: TwoHopRouterOutput = r;
    expect(out.hops.length).toBe(2);
    expect(out.person.personId).toBe("p1");
    expect(out.secondQuestion).toBeNull();
    expect(out.finalAnswer).toBe("answer");
    expect(out.trap).toBeNull();
  });

  it("handles a pipeline trap with part omitted by defaulting part to 0", async () => {
    const r = await routeTwoHop(input, resolveTwoHop(async () => ({ first: { unitId: null, excerpt: null, matchedBy: null }, second: null, trap: { kind: "wrong_person", reason: "not the subject" } })));

    expect(r.trap).toMatchObject({ kind: "wrong_person", reason: "not the subject" });
    expect(r.trap?.part).toBeUndefined();
    expect(r.finalAnswer).toBeNull();
  });
});
