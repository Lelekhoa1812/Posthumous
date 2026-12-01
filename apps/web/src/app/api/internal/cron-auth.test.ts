import { describe, expect, it } from "vitest";
import { cronAuthorized } from "./cron-auth";

function request(authorization?: string): Request {
  const headers = new Headers();
  if (authorization !== undefined) headers.set("authorization", authorization);
  return new Request("https://example.test/api/internal/outbox-drain", { method: "POST", headers });
}

describe("cronAuthorized", () => {
  it("rejects a missing or short secret", () => {
    const prior = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    expect(cronAuthorized(request("Bearer anything"))).toBe(false);
    process.env.CRON_SECRET = "short";
    expect(cronAuthorized(request("Bearer short"))).toBe(false);
    if (prior === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prior;
  });

  it("accepts only the exact bearer secret", () => {
    const prior = process.env.CRON_SECRET;
    const secret = "cron-secret-value-0123456789abcdef";
    process.env.CRON_SECRET = secret;
    expect(cronAuthorized(request(`Bearer ${secret}`))).toBe(true);
    expect(cronAuthorized(request(`Bearer ${secret}x`))).toBe(false);
    expect(cronAuthorized(request(`bearer ${secret}`))).toBe(false);
    expect(cronAuthorized(request("Bearer other-secret-value-0123456789"))).toBe(false);
    expect(cronAuthorized(request())).toBe(false);
    if (prior === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prior;
  });
});
