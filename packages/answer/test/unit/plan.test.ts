import type { Router } from "@posthumous/router";
import { describe, expect, it } from "vitest";
import { planAnswer } from "../../src/plan";
import { plannerUserText } from "../../src/prompts";
import { fakeRouter } from "./fake-router";
import { pack } from "./pack";

/** A router that records which role each call used. */
function roleRecorder(): { router: Router; roles: string[] } {
  const roles: string[] = [];
  const inner = fakeRouter([{ outcome: "ABSTAIN", propositions: [] }]);
  return {
    roles,
    router: {
      ...inner,
      complete: async (...args: Parameters<Router["complete"]>) => {
        roles.push(String((args[0] as { role?: string }).role));
        return inner.complete(...args);
      },
    },
  };
}

describe("which model plans (2026-12-23)", () => {
  it("sends the second look after an abstention to the recheck role", async () => {
    const first = roleRecorder();
    await planAnswer(first.router, { question: "Where was she born?", pack: pack([]) });
    const second = roleRecorder();
    await planAnswer(second.router, { question: "Where was she born?", pack: pack([]), failures: [{ id: "p1", failures: ["ABSTAIN_RECHECK"] }] });
    const repair = roleRecorder();
    await planAnswer(repair.router, { question: "Where was she born?", pack: pack([]), failures: [{ id: "p1", failures: ["UNGROUNDED"] }] });

    expect(first.roles[0]).toBe("answer_plan");
    expect(second.roles[0]).toBe("answer_recheck");
    expect(repair.roles[0]).toBe("answer_plan");
  });
});

describe("questions typed without Vietnamese marks (2026-12-23)", () => {
  const noted = (question: string) => plannerUserText(question, pack([])).includes("without diacritics");

  it("tells the planner to restore the marks, and changes nothing for other questions", () => {
    expect(noted("Me nghi day vao ngay nao?")).toBe(true);
    expect(noted("Me cuoi chong vao ngay nao the?")).toBe(true);
    expect(noted("Thu gui cho Ha nam 1998 duoc viet o dau?")).toBe(true);
    expect(noted("Mẹ nghỉ dạy vào ngày nào?")).toBe(false);
    expect(noted("When did she retire?")).toBe(false);
    expect(noted("Where was the 1998 letter to Hà written?")).toBe(false);
  });
});
