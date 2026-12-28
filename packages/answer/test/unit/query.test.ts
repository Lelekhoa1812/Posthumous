import { describe, expect, it } from "vitest";
import { extractQuery } from "../../src/query";

describe("extractQuery", () => {
  it("detects Vietnamese from diacritics and from function words", () => {
    expect(extractQuery("Năm 2004 Mai Linh có về Huế không?").language).toBe("vi");
    expect(extractQuery("nam 1979 toi khong ve hue").language).toBe("vi");
    expect(extractQuery("When did Mai Linh arrive in Melbourne?").language).toBe("en");
    expect(extractQuery("On 4 May 1982 our son was born. Em đặt tên cháu là Phạm Minh Khang.").language).toBe("mixed");
  });

  it("keeps unmarked Vietnamese as Vietnamese when thế is typed as the", () => {
    expect(extractQuery("Me cuoi chong vao ngay nao the?").language).toBe("vi");
  });

  it("keeps a yes/no không from being a negation, and keeps a real negator", () => {
    expect(extractQuery("Năm 2004 Mai Linh có về Huế không?").negated).toBe(false);
    expect(extractQuery("Did Mai Linh not go back to Huế?").negated).toBe(true);
    expect(extractQuery("Tôi không nhớ ngày xuống sân bay").negated).toBe(true);
  });

  it("finds names and time hints", () => {
    const named = extractQuery("When did Mai Linh meet Phạm Đức Hòa?");
    expect(named.entities).toContain("Mai Linh");
    expect(named.entities).toContain("Phạm Đức Hòa");
    expect(extractQuery("She arrived in the 70s.").timeFrom).toBe("1970-01-01");
    expect(extractQuery("She arrived in the 70s.").timeTo).toBe("1979-12-31");
    expect(extractQuery("Chuyện thập niên 80").timeFrom).toBe("1980-01-01");
    expect(extractQuery("Chuyện thập niên 80").timeTo).toBe("1989-12-31");
    expect(extractQuery("năm 1979").timeFrom).toBe("1979-01-01");
    expect(extractQuery("năm 1979").timeTo).toBe("1979-12-31");
    const month = extractQuery("tháng 7 năm 2006");
    expect(month.timeFrom).toBe("2006-07-01");
    expect(month.timeTo).toBe("2006-07-31");
    const feb = extractQuery("in February 1979");
    expect(feb.timeFrom).toBe("1979-02-01");
    expect(feb.timeTo).toBe("1979-02-28");
    const year = extractQuery("In 2006, what did she write?");
    expect(year.timeFrom).toBe("2006-01-01");
    expect(year.timeTo).toBe("2006-12-31");
  });

  it("normalizes whitespace and keeps the raw text", () => {
    const query = extractQuery("  When   did she arrive? ");
    expect(query.raw).toContain("When");
    expect(query.normalized).toBe("When did she arrive?");
    expect(query.terms).toContain("arrive");
    expect(query.terms).not.toContain("when");
  });
});
