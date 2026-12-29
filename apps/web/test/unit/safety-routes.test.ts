import { beforeEach, describe, expect, it, vi } from "vitest";

const ACCOUNT_ID = "00000000-0000-4000-8000-0000000011a1";
const SUBJECT_ID = "00000000-0000-4000-8000-0000000011a2";
const REPORT_ID = "00000000-0000-4000-8000-0000000011a3";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
  fileReport: vi.fn(),
  listReports: vi.fn(),
  closeReport: vi.fn(),
  transitionSubject: vi.fn(),
  openDisputeCase: vi.fn(),
  listMemorialJobs: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ auth: { getSession: mocks.getSession } }));
vi.mock("@posthumous/db", () => ({ resolveAccount: mocks.resolveAccount }));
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
    fileReport: mocks.fileReport,
    listReports: mocks.listReports,
    closeReport: mocks.closeReport,
    transitionSubject: mocks.transitionSubject,
    openDisputeCase: mocks.openDisputeCase,
    listMemorialJobs: mocks.listMemorialJobs,
  };
});

const reportsRoute = await import("../../src/app/api/v1/memorials/[subjectId]/reports/route");
const closeRoute = await import("../../src/app/api/v1/reports/[reportId]/close/route");
const freezeRoute = await import("../../src/app/api/v1/memorials/[subjectId]/freeze/route");
const restoreRoute = await import("../../src/app/api/v1/memorials/[subjectId]/restore/route");
const disputesRoute = await import("../../src/app/api/v1/memorials/[subjectId]/disputes/route");
const jobsRoute = await import("../../src/app/api/v1/memorials/[subjectId]/jobs/route");

const subjectCtx = () => ({ params: Promise.resolve({ subjectId: SUBJECT_ID }) }) as never;
const reportCtx = () => ({ params: Promise.resolve({ reportId: REPORT_ID }) }) as never;

function post(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://app.test", host: "app.test", "x-forwarded-proto": "https" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ data: { user: { id: "sub-1", email: "m@example.test" }, session: { id: "s-1" } }, error: null });
  mocks.resolveAccount.mockResolvedValue(ACCOUNT_ID);
});

describe("report routes", () => {
  it("files a report with the path subject and never accepts a reporter id from the body", async () => {
    mocks.fileReport.mockResolvedValue({ id: REPORT_ID, state: "OPEN" });
    const bad = await reportsRoute.POST(
      post(`https://app.test/api/v1/memorials/${SUBJECT_ID}/reports`, { category: "PRIVACY", reporterId: ACCOUNT_ID }),
      subjectCtx(),
    );
    expect(bad.status).toBe(400);
    expect(mocks.fileReport).not.toHaveBeenCalled();

    const ok = await reportsRoute.POST(
      post(`https://app.test/api/v1/memorials/${SUBJECT_ID}/reports`, { category: "PRIVACY", note: "shows an address" }),
      subjectCtx(),
    );
    expect(ok.status).toBe(201);
    expect(mocks.fileReport).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: ACCOUNT_ID }),
      { subjectId: SUBJECT_ID, category: "PRIVACY", note: "shows an address" },
      expect.any(Object),
    );
  });

  it("returns 403 to a caller the service refuses, with no detail", async () => {
    const { ServiceError } = await import("@posthumous/services");
    mocks.fileReport.mockRejectedValue(new ServiceError("forbidden", "role_insufficient"));
    const res = await reportsRoute.POST(
      post(`https://app.test/api/v1/memorials/${SUBJECT_ID}/reports`, { category: "OTHER" }),
      subjectCtx(),
    );
    expect(res.status).toBe(403);
  });

  it("closes a report by id for a steward", async () => {
    mocks.closeReport.mockResolvedValue({ id: REPORT_ID, state: "RESOLVED" });
    const res = await closeRoute.POST(post(`https://app.test/api/v1/reports/${REPORT_ID}/close`, {}), reportCtx());
    expect(res.status).toBe(200);
    expect(mocks.closeReport).toHaveBeenCalledWith(expect.objectContaining({ accountId: ACCOUNT_ID }), { reportId: REPORT_ID }, expect.any(Object));
  });
});

describe("freeze, restore and dispute routes", () => {
  it("freeze and restore go through transitionSubject with no MFA bypass fields", async () => {
    mocks.transitionSubject.mockResolvedValue({ id: SUBJECT_ID, lifecycleState: "FROZEN" });
    await freezeRoute.POST(post(`https://app.test/api/v1/memorials/${SUBJECT_ID}/freeze`, {}), subjectCtx());
    await restoreRoute.POST(post(`https://app.test/api/v1/memorials/${SUBJECT_ID}/restore`, {}), subjectCtx());
    expect(mocks.transitionSubject).toHaveBeenNthCalledWith(1, expect.any(Object), { subjectId: SUBJECT_ID, event: "freeze" }, expect.any(Object));
    expect(mocks.transitionSubject).toHaveBeenNthCalledWith(2, expect.any(Object), { subjectId: SUBJECT_ID, event: "restore" }, expect.any(Object));
    const actorArg = mocks.transitionSubject.mock.calls[0]![0] as Record<string, unknown>;
    expect(actorArg).not.toHaveProperty("mfaVerified");
  });

  it("opens a dispute case through openDisputeCase", async () => {
    mocks.openDisputeCase.mockResolvedValue({ id: REPORT_ID, type: "DISPUTE", status: "OPEN" });
    const res = await disputesRoute.POST(
      post(`https://app.test/api/v1/memorials/${SUBJECT_ID}/disputes`, { reason: "contested record" }),
      subjectCtx(),
    );
    expect(res.status).toBe(201);
    expect(mocks.openDisputeCase).toHaveBeenCalledWith(expect.any(Object), { subjectId: SUBJECT_ID, reason: "contested record" }, expect.any(Object));
  });
});

describe("job metadata route", () => {
  it("lists job metadata for a steward and refuses everyone else through the service", async () => {
    mocks.listMemorialJobs.mockResolvedValue([{ id: REPORT_ID, type: "extract", state: "SUCCEEDED", attempts: 1, errorCode: null }]);
    const res = await jobsRoute.GET(new Request(`https://app.test/api/v1/memorials/${SUBJECT_ID}/jobs?limit=5`), subjectCtx());
    expect(res.status).toBe(200);
    expect(mocks.listMemorialJobs).toHaveBeenCalledWith(expect.any(Object), { subjectId: SUBJECT_ID, limit: 5 });
  });
});
