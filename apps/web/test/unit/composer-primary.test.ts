import { describe, expect, it } from "vitest";
import { composerPrimaryKind } from "../../src/lib/talk/composer-primary";

describe("composerPrimaryKind", () => {
  it("keeps Stop as the primary action while a question is waiting", () => {
    expect(composerPrimaryKind("thinking")).toBe("stop");
  });

  it("keeps Send as the primary action while the room is ready", () => {
    expect(composerPrimaryKind("ready")).toBe("send");
  });
});
