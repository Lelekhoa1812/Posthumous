import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ACCOUNT_ID = "00000000-0000-4000-8000-0000000017a1";
const SUBJECT_ID = "00000000-0000-4000-8000-0000000017a2";
const EXPORT_ID = "00000000-0000-4000-8000-0000000017a3";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
  issueExportDownload: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: mocks.getSession,
  },
}));

vi.mock("@posthumous/db", () => ({
  resolveAccount: mocks.resolveAccount,
}));

vi.mock("@posthumous/services", () => {
  class ServiceError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    ServiceError,
    issueExportDownload: mocks.issueExportDownload,
  };
});

const downloadRoute = await import(
  "../../src/app/api/v1/memorials/[subjectId]/exports/[exportId]/download/route"
);

function ctx() {
  return { params: Promise.resolve({ subjectId: SUBJECT_ID, exportId: EXPORT_ID }) } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({
    data: { user: { id: "u-1", email: "keeper@example.test", name: "Keeper" }, session: { id: "sess-1" } },
    error: null,
  });
  mocks.resolveAccount.mockResolvedValue(ACCOUNT_ID);
});

describe("Wave 17A: export download POST hardening", () => {
  it("returns 405 with Allow: POST on GET and never invokes issueExportDownload", async () => {
    const res = await downloadRoute.GET();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "method_not_allowed" });
    expect(mocks.issueExportDownload).not.toHaveBeenCalled();
  });

  it("blocks cross-origin POST with 403 cross_origin_forbidden via handle()/checkSameOrigin()", async () => {
    const req = new Request(
      `https://posthumous.app/api/v1/memorials/${SUBJECT_ID}/exports/${EXPORT_ID}/download`,
      {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: "{}",
      },
    );
    const res = await downloadRoute.POST(req, ctx());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "cross_origin_forbidden" });
    expect(mocks.issueExportDownload).not.toHaveBeenCalled();
  });

  it("succeeds on same-origin POST and returns JSON download payload with no-store & no-referrer", async () => {
    mocks.issueExportDownload.mockResolvedValue({
      download: {
        exportId: EXPORT_ID,
        url: "https://storage.example/signed-archive.zip?X-Amz-Signature=abc",
        expiresAt: "2026-12-07T01:00:00.000Z",
        sha256: "a".repeat(64),
        byteSize: 2048,
      },
      requestId: "00000000-0000-4000-8000-0000000017aa",
    });

    const req = new Request(
      `https://posthumous.app/api/v1/memorials/${SUBJECT_ID}/exports/${EXPORT_ID}/download`,
      {
        method: "POST",
        headers: {
          origin: "https://posthumous.app",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: "{}",
      },
    );
    const res = await downloadRoute.POST(req, ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await res.json()).toMatchObject({
      download: {
        exportId: EXPORT_ID,
        url: "https://storage.example/signed-archive.zip?X-Amz-Signature=abc",
      },
      requestId: "00000000-0000-4000-8000-0000000017aa",
    });
    expect(mocks.issueExportDownload).toHaveBeenCalledTimes(1);
    expect(mocks.issueExportDownload).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: ACCOUNT_ID }),
      SUBJECT_ID,
      EXPORT_ID,
    );
  });

  it("ExportStudio uses POST (not GET) when calling /exports/:exportId/download", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/exports/export-studio.tsx"), "utf8");
    const start = src.indexOf("async function downloadArchive");
    const end = src.indexOf("return (", start);
    const downloadFn = src.slice(start, end);
    expect(downloadFn).toContain('method: "POST"');
    expect(downloadFn).not.toContain('method: "GET"');
    expect(downloadFn).toContain("triggerBrowserDownload(body.download.url)");
  });
});
