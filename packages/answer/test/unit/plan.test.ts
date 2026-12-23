import type { Router } from "@posthumous/router";
import { describe, expect, it } from "vitest";
import { planAnswer } from "../../src/plan";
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
