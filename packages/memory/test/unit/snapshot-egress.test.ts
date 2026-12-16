import { compileSqlText } from "@posthumous/db";
import { describe, expect, it } from "vitest";
import { copyPriorVectorQuery, priorHashesQuery } from "../../src/snapshot";

const WS = "00000000-0000-0000-0000-000000000001";
const SUBJECT = "00000000-0000-0000-0000-000000000002";
const UNIT = "00000000-0000-0000-0000-000000000003";

// A 2048-number embedding is about 20 KB as text. Read back per unit on every snapshot build, it is the largest egress in the design.
describe("snapshot build keeps embeddings inside the database", () => {
  it("the prior-vector lookup returns hashes, never the vector", () => {
    const text = compileSqlText(priorHashesQuery(WS, SUBJECT, "model", 2048, ["aa"]));
    const select = text.slice(0, text.search(/\bfrom\b/i));
    expect(select).toMatch(/encode\(u\.text_sha256, 'hex'\) as hash/);
    expect(select).not.toMatch(/embedding/i);
    expect(text).not.toMatch(/::text\s+as\s+embedding/i);
  });

  it("the copy is one server-side insert-select that returns only the unit id", () => {
    const text = compileSqlText(copyPriorVectorQuery(WS, SUBJECT, "model", 2048, UNIT, "aa"));
    expect(text).toMatch(/^\s*insert into unit_embeddings/i);
    expect(text).toMatch(/select [^]*e\.embedding\s+from retrieval_units u/i);
    expect(text).toMatch(/limit 1\s+returning unit_id\s*$/i);
    expect(text).not.toMatch(/returning[^]*embedding/i);
    expect(text).not.toMatch(/embedding::text/i);
  });
});
