import { SUBJECT_EVENTS } from "@posthumous/contracts";
import { MACHINE_CATALOG } from "@posthumous/core";
import { describe, expect, it } from "vitest";
import { SUBJECT_EVENT_ACTIONS } from "../../src/subjects.js";

describe("subject lifecycle events", () => {
  it("contracts list exactly the core machine events", () => {
    expect([...SUBJECT_EVENTS].sort()).toEqual([...MACHINE_CATALOG.subject.events].sort());
  });

  it("maps every event to an ABAC action or marks it job-only", () => {
    expect(Object.keys(SUBJECT_EVENT_ACTIONS).sort()).toEqual([...SUBJECT_EVENTS].sort());
    expect(SUBJECT_EVENT_ACTIONS.confirm_deleted).toBeNull();
  });

  it("never authorizes a lifecycle event through open_dispute", () => {
    expect(Object.values(SUBJECT_EVENT_ACTIONS)).not.toContain("open_dispute");
  });
});
