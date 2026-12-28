import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
const talkCss = readFileSync(resolve(__dirname, "../../src/components/talk/talk.module.css"), "utf8");

describe("talk room dock", () => {
  it("keeps Stop and the composer reachable without scrolling the transcript away", () => {
    expect(talkCss.includes("overflow: hidden")).toBe(true);
    expect(talkCss.includes("overflow-y: auto")).toBe(true);
    expect(talkRoom.includes("styles.dock")).toBe(true);
    const dockAt = talkRoom.indexOf("styles.dock");
    const dock = talkRoom.slice(dockAt);
    expect(dockAt).toBeGreaterThan(-1);
    expect(dock.includes("styles.composer")).toBe(true);
    expect(dock.includes("copy.stop")).toBe(true);
  });

  it("does not hide Stop while a question is waiting", () => {
    expect(talkRoom.includes('composerPrimaryKind(phase) === "stop" ? copy.stop : copy.send')).toBe(true);
    expect(talkCss.includes(".stop {\n  display: none")).toBe(false);
  });
});
