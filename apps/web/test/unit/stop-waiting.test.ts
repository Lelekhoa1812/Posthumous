import { describe, expect, it } from "vitest";
import { hearAgainVisible, isStoppedExchange, stopWaitingExchange, stoppedReplyActionsOpen } from "../../src/lib/talk/stop-waiting";

describe("stopWaitingExchange", () => {
  it("marks a question with no reply as cancelled", () => {
    expect(stopWaitingExchange(0, true)).toEqual({ status: "failed", code: "turn_cancelled" });
  });

  it("keeps a partial reply marked stopped rather than cancelled", () => {
    expect(stopWaitingExchange(1, true)).toEqual({ status: "failed", code: "turn_stopped" });
  });

  it("keeps a partial reply marked stopped when cancel is not confirmed", () => {
    expect(stopWaitingExchange(2, false)).toEqual({ status: "failed", code: "turn_stop_unconfirmed" });
  });

  it("treats stopped and cancelled codes as a stop mark", () => {
    expect(isStoppedExchange("turn_stopped")).toBe(true);
    expect(isStoppedExchange("turn_cancelled")).toBe(true);
    expect(isStoppedExchange("turn_failed")).toBe(false);
  });

  it("opens copy and quote for a stopped reply that already has lines", () => {
    expect(stoppedReplyActionsOpen("failed", "turn_stopped", "NONE")).toBe(true);
    expect(stoppedReplyActionsOpen("failed", "turn_cancelled", "NONE")).toBe(false);
    expect(stoppedReplyActionsOpen("answered", null, "CRISIS")).toBe(false);
  });

  it("opens copy and quote for a network drop that already showed lines", () => {
    expect(stoppedReplyActionsOpen("failed", "network", "NONE")).toBe(true);
  });

  it("opens copy and quote for an unknown drop that already showed lines", () => {
    expect(stoppedReplyActionsOpen("failed", "turn_unknown", "NONE")).toBe(true);
  });

  it("opens copy and quote for a waiting reply that already showed verified lines", () => {
    expect(stoppedReplyActionsOpen("waiting", null, "NONE", 2)).toBe(true);
  });

  it("keeps copy and quote closed for a waiting reply with no lines", () => {
    expect(stoppedReplyActionsOpen("waiting", null, "NONE", 0)).toBe(false);
  });
});

describe("hearAgainVisible", () => {
  it("lets the listener hear verified lines after an unknown drop", () => {
    expect(hearAgainVisible("failed", "turn_unknown", "NONE")).toBe(true);
  });

  it("keeps Hear again closed for crisis wording", () => {
    expect(hearAgainVisible("failed", "turn_unknown", "CRISIS")).toBe(false);
  });

  it("lets the listener hear verified lines after a network drop", () => {
    expect(hearAgainVisible("failed", "network", "NONE")).toBe(true);
  });

  it("lets the listener hear verified lines while a dropped answer is still being restored", () => {
    expect(hearAgainVisible("waiting", null, "NONE", 2)).toBe(true);
  });
});
