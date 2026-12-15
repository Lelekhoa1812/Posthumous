import { describe, expect, it } from "vitest";
import { askWithConnectRetry } from "../../src/eval/run";

const connectError = () => new Error("timeout exceeded when trying to connect");

describe("askWithConnectRetry", () => {
  it("returns the first answer when nothing fails", async () => {
    let calls = 0;
    const out = await askWithConnectRetry(async () => (calls++, "ok"), { delaysMs: [0, 0] });
    expect(out).toBe("ok");
    expect(calls).toBe(1);
  });

  it("retries a connect timeout and returns the later answer", async () => {
    let calls = 0;
    const logs: string[] = [];
    const out = await askWithConnectRetry(
      async () => {
        calls++;
        if (calls < 3) throw connectError();
        return "answered";
      },
      { delaysMs: [0, 0], log: (line) => logs.push(line), itemId: "hard-fict-vi-mh-11" },
    );
    expect(out).toBe("answered");
    expect(calls).toBe(3);
    expect(logs).toEqual([
      "item hard-fict-vi-mh-11 connect timeout, retry 1 after 0ms",
      "item hard-fict-vi-mh-11 connect timeout, retry 2 after 0ms",
    ]);
  });

  it("gives up after the configured retries and rethrows the last connect timeout", async () => {
    let calls = 0;
    await expect(
      askWithConnectRetry(
        async () => {
          calls++;
          throw connectError();
        },
        { delaysMs: [0, 0] },
      ),
    ).rejects.toThrow("timeout exceeded when trying to connect");
    expect(calls).toBe(3);
  });

  it("retries a DNS lookup failure and a dropped connection, then succeeds", async () => {
    let calls = 0;
    const out = await askWithConnectRetry(
      async () => {
        calls++;
        if (calls === 1) throw new Error("getaddrinfo ENOTFOUND ep-example.pooler.example.test");
        if (calls === 2) throw new Error("Connection terminated due to connection timeout");
        return "ok";
      },
      { delaysMs: [0, 0] },
    );
    expect(out).toBe("ok");
    expect(calls).toBe(3);
  });

  it("does not retry a provider deadline, since that can be a real slow answer", async () => {
    let calls = 0;
    await expect(
      askWithConnectRetry(
        async () => {
          calls++;
          throw new Error("The operation was aborted due to timeout");
        },
        { delaysMs: [0, 0] },
      ),
    ).rejects.toThrow("aborted due to timeout");
    expect(calls).toBe(1);
  });

  it("does not retry other errors, so a real failure still scores", async () => {
    let calls = 0;
    await expect(
      askWithConnectRetry(
        async () => {
          calls++;
          throw new Error("model returned invalid JSON");
        },
        { delaysMs: [0, 0] },
      ),
    ).rejects.toThrow("model returned invalid JSON");
    expect(calls).toBe(1);
  });

  it("uses the default delays when none are given", () => {
    // Guard the shipped defaults: two retries, short enough to keep a run's wall clock sane.
    return import("../../src/eval/run").then((mod) => {
      expect(mod.CONNECT_RETRY_DELAYS_MS).toEqual([1_000, 3_000]);
    });
  });
});
