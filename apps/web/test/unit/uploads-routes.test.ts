import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ACCOUNT_ID = "00000000-0000-4000-8000-0000000008d1";
const SUBJECT_ID = "00000000-0000-4000-8000-0000000008d2";
const UPLOAD_ID = "00000000-0000-4000-8000-0000000008d3";
const WS_ID = "00000000-0000-4000-8000-0000000008d4";
const ASSET_ID = "00000000-0000-4000-8000-0000000008d5";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
  createUpload: vi.fn(),
  listUploadParts: vi.fn(),
  signUploadParts: vi.fn(),
  completeUpload: vi.fn(),
  abortUpload: vi.fn(),
  start: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ auth: { getSession: mocks.getSession } }));
vi.mock("@posthumous/db", () => ({ resolveAccount: mocks.resolveAccount }));
vi.mock("workflow/api", () => ({ start: mocks.start }));
// Named mock of the workflow module: the route must start it, never run its steps in a unit test.
vi.mock("../../workflows/ingest-asset", () => ({ ingestAsset: { name: "ingestAsset-mock" } }));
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
    createUpload: mocks.createUpload,
    listUploadParts: mocks.listUploadParts,
    signUploadParts: mocks.signUploadParts,
    completeUpload: mocks.completeUpload,
    abortUpload: mocks.abortUpload,
  };
});

const { ServiceError } = await import("@posthumous/services");
const openRoute = await import("../../src/app/api/v1/memorials/[subjectId]/uploads/route");
const partsRoute = await import("../../src/app/api/v1/uploads/[id]/parts/route");
const completeRoute = await import("../../src/app/api/v1/uploads/[id]/complete/route");
const abortRoute = await import("../../src/app/api/v1/uploads/[id]/abort/route");

const origin = "https://app.example.test";

function req(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Request {
  return new Request(`${origin}${path}`, {
    method,
    headers: { "content-type": "application/json", origin, host: "app.example.test", ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function subjectCtx() {
  return { params: Promise.resolve({ subjectId: SUBJECT_ID }) } as never;
}
function uploadCtx() {
  return { params: Promise.resolve({ id: UPLOAD_ID }) } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ data: { user: { id: "user-1", email: "k@example.test" }, session: { id: "s-1" } } });
  mocks.resolveAccount.mockResolvedValue(ACCOUNT_ID);
});

describe("POST /api/v1/memorials/:subjectId/uploads", () => {
  it("opens an upload and returns 201 with the part size and ids", async () => {
    mocks.createUpload.mockResolvedValueOnce({ uploadId: UPLOAD_ID, partSizeBytes: 8 * 1024 * 1024 });
    const res = await openRoute.POST(req("POST", `/api/v1/memorials/${SUBJECT_ID}/uploads`, { any: 1 }), subjectCtx());
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ uploadId: UPLOAD_ID });
    expect(mocks.createUpload).toHaveBeenCalledWith(expect.objectContaining({ accountId: ACCOUNT_ID }), SUBJECT_ID, { any: 1 }, expect.any(Object));
  });

  it("maps a listener's refusal to 403 and does not leak the reason beyond the service code", async () => {
    mocks.createUpload.mockRejectedValueOnce(new ServiceError("forbidden", "role_insufficient"));
    const res = await openRoute.POST(req("POST", `/api/v1/memorials/${SUBJECT_ID}/uploads`, {}), subjectCtx());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "role_insufficient" });
  });

  it("refuses a cross-site request before touching the service", async () => {
    const res = await openRoute.POST(
      req("POST", `/api/v1/memorials/${SUBJECT_ID}/uploads`, {}, { origin: "https://evil.example" }),
      subjectCtx(),
    );
    expect(res.status).toBe(403);
    expect(mocks.createUpload).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    mocks.getSession.mockResolvedValueOnce({ data: null, error: new Error("no session") });
    const res = await openRoute.POST(req("POST", `/api/v1/memorials/${SUBJECT_ID}/uploads`, {}), subjectCtx());
    expect(res.status).toBe(401);
    expect(mocks.createUpload).not.toHaveBeenCalled();
  });
});

describe("/api/v1/uploads/:id/parts", () => {
  it("GET lists the server's parts for resume", async () => {
    mocks.listUploadParts.mockResolvedValueOnce({ uploadId: UPLOAD_ID, parts: [{ partNumber: 1, etag: "e", size: 8 }] });
    const res = await partsRoute.GET(req("GET", `/api/v1/uploads/${UPLOAD_ID}/parts`), uploadCtx());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ parts: [{ partNumber: 1 }] });
  });

  it("POST signs the requested parts", async () => {
    mocks.signUploadParts.mockResolvedValueOnce({ uploadId: UPLOAD_ID, parts: [{ partNumber: 2, url: "https://signed.example/2" }] });
    const res = await partsRoute.POST(req("POST", `/api/v1/uploads/${UPLOAD_ID}/parts`, { partNumbers: [2] }), uploadCtx());
    expect(res.status).toBe(200);
    expect(mocks.signUploadParts).toHaveBeenCalledWith(expect.any(Object), UPLOAD_ID, { partNumbers: [2] });
  });

  it("maps another account's upload to 404", async () => {
    mocks.listUploadParts.mockRejectedValueOnce(new ServiceError("not_found", "upload_not_found"));
    const res = await partsRoute.GET(req("GET", `/api/v1/uploads/${UPLOAD_ID}/parts`), uploadCtx());
    expect(res.status).toBe(404);
  });
});

describe("POST /api/v1/uploads/:id/complete", () => {
  const asset = { id: ASSET_ID, subjectId: SUBJECT_ID, kind: "AUDIO", state: "UPLOADING", contentSha256: "a".repeat(64), requestId: "r" };

  it("completes, starts ingest-asset with server ids, and returns only the asset", async () => {
    mocks.completeUpload.mockResolvedValueOnce({ workspaceId: WS_ID, subjectId: SUBJECT_ID, uploadId: UPLOAD_ID, asset });
    mocks.start.mockResolvedValueOnce({ runId: "run-1" });
    const res = await completeRoute.POST(req("POST", `/api/v1/uploads/${UPLOAD_ID}/complete`, { parts: [] }), uploadCtx());

    expect(res.status).toBe(200);
    expect(mocks.start).toHaveBeenCalledWith(expect.anything(), [
      { workspaceId: WS_ID, subjectId: SUBJECT_ID, assetId: ASSET_ID, uploadId: UPLOAD_ID },
    ]);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual(asset);
    expect(body).not.toHaveProperty("workspaceId");
  });

  it("reports a failed workflow start as 500 so the client retries completion", async () => {
    mocks.completeUpload.mockResolvedValueOnce({ workspaceId: WS_ID, subjectId: SUBJECT_ID, uploadId: UPLOAD_ID, asset });
    mocks.start.mockRejectedValueOnce(new Error("queue down"));
    const res = await completeRoute.POST(req("POST", `/api/v1/uploads/${UPLOAD_ID}/complete`, { parts: [] }), uploadCtx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "ingest_start_failed" });
  });

  it("maps a checksum or ETag mismatch to 400 and starts nothing", async () => {
    mocks.completeUpload.mockRejectedValueOnce(new ServiceError("invalid", "parts_mismatch"));
    const res = await completeRoute.POST(req("POST", `/api/v1/uploads/${UPLOAD_ID}/complete`, { parts: [] }), uploadCtx());
    expect(res.status).toBe(400);
    expect(mocks.start).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/uploads/:id/abort", () => {
  it("aborts and returns the state", async () => {
    mocks.abortUpload.mockResolvedValueOnce({ uploadId: UPLOAD_ID, state: "ABORTED", requestId: "r" });
    const res = await abortRoute.POST(req("POST", `/api/v1/uploads/${UPLOAD_ID}/abort`), uploadCtx());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ state: "ABORTED" });
  });
});

describe("quarantine stays private", () => {
  function routeFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? routeFiles(path) : name === "route.ts" ? [path] : [];
    });
  }

  const uploadRoutes = routeFiles(resolve(__dirname, "../../src/app/api/v1/uploads"));
  const openRouteFile = resolve(__dirname, "../../src/app/api/v1/memorials/[subjectId]/uploads/route.ts");

  it("exposes no GET on open or complete or abort routes, so nothing can read quarantined bytes", () => {
    const closed = uploadRoutes.filter((file) => /\/(complete|abort)\/route\.ts$/.test(file));
    expect(closed).toHaveLength(2);
    for (const file of closed) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/export async function GET/);
    }
  });

  it("never reaches promotion, signed downloads or the quarantine key from any upload route", () => {
    for (const file of [...uploadRoutes, openRouteFile]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/promoteQuarantineToOriginal|getSignedUrl|presignAttachmentGet|quarantineObjectKey/);
    }
  });
});
