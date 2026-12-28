import { describe, expect, it } from "vitest";
import { talkRoomBusy } from "../../src/lib/talk/room-busy";

describe("talkRoomBusy", () => {
  it("is busy while the room is opening", () => {
    expect(talkRoomBusy("opening")).toBe(true);
  });

  it("is busy while a question is being answered", () => {
    expect(talkRoomBusy("thinking")).toBe(true);
  });

  it("is not busy when the listener can ask", () => {
    expect(talkRoomBusy("ready")).toBe(false);
    expect(talkRoomBusy("listening")).toBe(false);
  });
});
