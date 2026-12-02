import { describe, expect, it } from "vitest";
import { extractQuery } from "../../src/query";

function span(raw: string): [string | null, string | null] {
  const q = extractQuery(raw);
  return [q.timeFrom, q.timeTo];
}

describe("decade and year-range parsing (M3-6)", () => {
  it("parses four-digit decades in English", () => {
    expect(span("What happened in the 1940s?")).toEqual(["1940-01-01", "1949-12-31"]);
    expect(span("Tell me about the 1940s.")).toEqual(["1940-01-01", "1949-12-31"]);
  });

  it("parses spelled-out and apostrophe decades in English", () => {
    expect(span("What happened in the forties?")).toEqual(["1940-01-01", "1949-12-31"]);
    expect(span("Where did you live in the '40s?")).toEqual(["1940-01-01", "1949-12-31"]);
    expect(span("Where did you live in the ’40s?")).toEqual(["1940-01-01", "1949-12-31"]);
  });

  it("parses Vietnamese decades with thập niên and những năm", () => {
    expect(span("Chuyện gì xảy ra thập niên 1940?")).toEqual(["1940-01-01", "1949-12-31"]);
    expect(span("Chuyện những năm 1940 ở Huế")).toEqual(["1940-01-01", "1949-12-31"]);
    expect(span("Những năm 40 ở Huế thì sao?")).toEqual(["1940-01-01", "1949-12-31"]);
  });

  it("parses Vietnamese two-digit decades năm 40", () => {
    expect(span("Năm 40 bà ở đâu?")).toEqual(["1940-01-01", "1949-12-31"]);
  });

  it("keeps age phrases out of the time filter", () => {
    expect(span("When she was in her forties, where did she work?")).toEqual([null, null]);
    expect(span("Khi tôi năm 40 tuổi thì sao?")).toEqual([null, null]);
  });

  it("parses an en-dash year range as one span, in both languages", () => {
    expect(span("Chuyện năm 1945–1950 ở Huế")).toEqual(["1945-01-01", "1950-12-31"]);
    expect(span("What happened 1945-1950?")).toEqual(["1945-01-01", "1950-12-31"]);
  });

  it("parses 'from X to Y' and 'từ X đến Y' year ranges", () => {
    expect(span("What happened from 1945 to 1950?")).toEqual(["1945-01-01", "1950-12-31"]);
    expect(span("Chuyện gì xảy ra từ 1945 đến 1950?")).toEqual(["1945-01-01", "1950-12-31"]);
  });

  it("parses 'between X and Y' ranges", () => {
    expect(span("What did you do between 1945 and 1950?")).toEqual(["1945-01-01", "1950-12-31"]);
  });

  it("keeps the earlier single-year and month behaviour", () => {
    expect(span("She arrived in the 70s.")).toEqual(["1970-01-01", "1979-12-31"]);
    expect(span("năm 1979")).toEqual(["1979-01-01", "1979-12-31"]);
  });
});
