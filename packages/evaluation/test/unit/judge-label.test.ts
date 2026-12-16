import { describe, expect, it } from "vitest";
import { stripAttributionLabel } from "../../src/eval/judge";

// Labels are what attributeLine in packages/answer/src/frames.ts renders. They name the cited source and are not claims.
describe("stripAttributionLabel", () => {
  it.each([
    ['Trong "Cousin birth year": "Trần Văn Quang"', '"Trần Văn Quang"'],
    ['Trong "Thư năm 2014", người em họ viết: "Anh sinh năm 1990."', '"Anh sinh năm 1990."'],
    ['Người bác viết: "Con đừng lo."', '"Con đừng lo."'],
    ['Một ghi chú trong gia đình ghi: "Nhớ mua cá."', '"Nhớ mua cá."'],
    ['In "Lemon tree", a cousin wrote: "It was 1995."', '"It was 1995."'],
    ['A cousin wrote: "It was 1995."', '"It was 1995."'],
    ['From "Cousin birth year": "Sydney, 3 November 2014"', '"Sydney, 3 November 2014"'],
    ['A family note says: "Call Mum."', '"Call Mum."'],
  ])("removes the label from %s", (input, expected) => {
    expect(stripAttributionLabel(input)).toBe(expected);
  });

  it("leaves model-written claims and unquoted text alone", () => {
    for (const text of [
      "She wrote the letter in Sydney.",
      'Trong thư, bà viết rằng "ngày mai".',
      'From the harbour: she left in 1981.',
      'Trong "Tên": nội dung không có ngoặc kép',
      "",
    ]) {
      expect(stripAttributionLabel(text)).toBe(text);
    }
  });

  it("keeps the whole line when nothing but the label would remain", () => {
    expect(stripAttributionLabel('From "Title": ')).toBe('From "Title": ');
  });
});
