import { describe, expect, it } from "vitest";
import { boostWindowUnits, pickAnchor, relativeRequest, windowForAnchor } from "../../src/anchors";

const birth = {
  statement: "I was born on 12 March 1948 in Huế.",
  validFrom: null,
  assertionKind: "SUBJECT_DIRECT",
  polarity: "POSITIVE",
};

const viBirth = {
  statement: "Tôi sinh ngày 12 tháng 3 năm 1948 ở Huế.",
  validFrom: null,
  assertionKind: "SUBJECT_DIRECT",
  polarity: "POSITIVE",
};

describe("first-person and second-person age anchors (M3-5)", () => {
  it("reads 'when I was 20' as an age anchor", () => {
    expect(relativeRequest("When I was 20, what did I do?")).toEqual({ kind: "age", age: 20 });
    const picked = pickAnchor("When I was 20, what did I do?", [birth]);
    expect(picked).toMatchObject({ iso: "1948-03-12", kind: "age", age: 20 });
    expect(windowForAnchor("1948-03-12", "age", 20)).toEqual({ from: "1968-03-12", to: "1969-03-11" });
  });

  it("reads 'when you were 20' as an age anchor", () => {
    expect(relativeRequest("When you were 20, where did you live?")).toEqual({ kind: "age", age: 20 });
  });

  it("reads Vietnamese 'khi tôi 20 tuổi' as an age anchor", () => {
    expect(relativeRequest("Khi tôi 20 tuổi thì tôi làm gì?")).toEqual({ kind: "age", age: 20 });
    expect(pickAnchor("Khi tôi 20 tuổi thì tôi làm gì?", [viBirth])).toMatchObject({ iso: "1948-03-12", age: 20 });
  });

  it("reads Vietnamese number words, including 'lúc ba hai mươi tuổi' (my father, twenty)", () => {
    expect(relativeRequest("Lúc ba hai mươi tuổi thì sao?")).toEqual({ kind: "age", age: 20 });
    expect(relativeRequest("Lúc hai mươi ba tuổi thì sao?")).toEqual({ kind: "age", age: 23 });
    expect(relativeRequest("Lúc mười lăm tuổi thì sao?")).toEqual({ kind: "age", age: 15 });
    expect(relativeRequest("Lúc ba mươi tuổi thì sao?")).toEqual({ kind: "age", age: 30 });
  });

  it("recognises 'when you were young' and 'hồi ông còn trẻ' without inventing an age window", () => {
    expect(relativeRequest("When you were young, what did you love?")).toEqual({ kind: "youth" });
    expect(relativeRequest("Hồi ông còn trẻ ông làm nghề gì?")).toEqual({ kind: "youth" });
    expect(windowForAnchor("1948-03-12", "youth")).toBeNull();
    expect(pickAnchor("When you were young, what did you love?", [birth])).toBeNull();
  });
});

describe("'after the war' style anchors (M3-5)", () => {
  const warEnded = {
    statement: "The war ended on 2 September 1945.",
    validFrom: null,
    assertionKind: "SUBJECT_DIRECT",
    polarity: "POSITIVE",
  };

  it("sets no window when no approved claim names the anchor event", () => {
    expect(relativeRequest("What did she write after the war?")).toEqual({ kind: "after" });
    expect(pickAnchor("What did she write after the war?", [birth])).toBeNull();
  });

  it("sets a window from a dated anchor event that exists", () => {
    const picked = pickAnchor("What did she write after the war?", [warEnded]);
    expect(picked).toMatchObject({ iso: "1945-09-02", kind: "after" });
    expect(windowForAnchor("1945-09-02", "after")).toEqual({ from: "1945-09-03", to: "1946-12-31" });
  });

  it("reads 'sau chiến tranh' as an after-anchor on the war", () => {
    expect(relativeRequest("Chị ấy viết gì sau chiến tranh?")).toEqual({ kind: "after" });
    const claim = {
      statement: "Ngày 2 tháng 9 năm 1945 chiến tranh kết thúc.",
      validFrom: null,
      assertionKind: "SUBJECT_DIRECT",
      polarity: "POSITIVE",
    };
    expect(pickAnchor("Chị ấy viết gì sau chiến tranh?", [claim])).toMatchObject({ iso: "1945-09-02", kind: "after" });
  });

  it("sets no window when two equally matching claims give different dates", () => {
    const other = { ...warEnded, statement: "The war ended on 15 August 1945." };
    expect(pickAnchor("What did she write after the war?", [warEnded, other])).toBeNull();
  });
});

describe("soft relative-time boost (M3-5)", () => {
  const window = { from: "1980-01-01", to: "1980-12-31" };
  const u = (id: string, from: string | null, to: string | null) => ({ id, timeFrom: from, timeTo: to });

  it("moves in-window units first and drops nothing", () => {
    const units = [u("a", "1975-01-01", "1975-12-31"), u("b", "1980-03-01", "1980-03-01"), u("c", null, null)];
    const boosted = boostWindowUnits(units, window);
    expect(boosted.map((item) => item.id)).toEqual(["b", "a", "c"]);
    expect(boosted).toHaveLength(units.length);
  });

  it("falls back to the unfiltered order when no unit is in the window", () => {
    const units = [u("a", "1975-01-01", "1975-12-31"), u("b", null, null)];
    expect(boostWindowUnits(units, window)).toEqual(units);
  });

  it("never returns an empty list for a non-empty pack", () => {
    const units = [u("a", "1975-01-01", "1975-12-31")];
    expect(boostWindowUnits(units, window).length).toBe(1);
  });
});
