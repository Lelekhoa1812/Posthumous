import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CassetteMissError, cassetteIdentity, createCassetteFetch } from "../../src/cassette";

const token = ["nvapi", "cassetteTestKey000000"].join("-");
const vendor = ["sk", "cassetteTestKey0000001"].join("-");
const password = "plainpasswordvalue99";

function request(key: string): { url: string; init: RequestInit } {
  return {
    url: "https://integrate.api.nvidia.com/v1/chat/completions",
    init: {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "nvidia/nemotron-test", api_key: key, messages: [{ role: "user", content: "hello" }] }),
    },
  };
}

describe("cassette", () => {
  it("strips secrets from the file and does not fall through on a replay miss", async () => {
    const dir = mkdtempSync(join(tmpdir(), "posthumous-cassette-"));
    let calls = 0;
    const fetch = createCassetteFetch({
      dir,
      mode: "record",
      fetch: async () => {
        calls += 1;
        return new Response(JSON.stringify({ answer: token, api_key: password, note: vendor }), {
          status: 200,
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-request-id": "req-1" },
        });
      },
    });

    const first = request(password);
    const second = request("another-secret-value");
    expect(cassetteIdentity(first.url, String(first.init.body)).hash).toBe(cassetteIdentity(second.url, String(second.init.body)).hash);

    const live = await fetch(first.url, first.init);
    expect(await live.text()).toContain(token);
    await fetch(second.url, second.init);
    expect(calls).toBe(2);
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    const stored = readFileSync(join(dir, files[0] ?? ""), "utf8");
    expect(stored).not.toContain(token);
    expect(stored).not.toContain(vendor);
    expect(stored).not.toContain(password);
    expect(stored.toLowerCase()).not.toContain("bearer");
    expect(stored).not.toContain("authorization");

    let replayCalls = 0;
    const replay = createCassetteFetch({
      dir,
      mode: "replay",
      fetch: async () => {
        replayCalls += 1;
        throw new Error("network");
      },
    });
    const played = await replay(first.url, first.init);
    expect(replayCalls).toBe(0);
    const body = await played.text();
    expect(body).not.toContain(token);
    expect(body).not.toContain(password);

    const empty = createCassetteFetch({
      dir: mkdtempSync(join(tmpdir(), "posthumous-cassette-miss-")),
      mode: "replay",
      fetch: async () => {
        throw new Error("network");
      },
    });
    await expect(empty(first.url, first.init)).rejects.toBeInstanceOf(CassetteMissError);
  });
});
