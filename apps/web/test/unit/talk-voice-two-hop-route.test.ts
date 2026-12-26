import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "../../src/app/api/v1/talk/[sessionId]/two-hop/route";
import { talkVoiceTwoHop } from "@posthumous/services";

vi.mock("@posthumous/services", () => ({
  talkVoiceTwoHop: vi.fn(),
}));

const mockTalkVoiceTwoHop = vi.mocked(talkVoiceTwoHop);

vi.mock("@/lib/api", () => ({
  handle: (request: Request, fn: (actor: unknown) => Promise<unknown>) => fn({ accountId: "actor-1" }),
  json: (value: unknown) => ({ status: 200, json: value }),
  problem: (status: number, code: string) => ({ status, code }),
  readJson: async (request: Request) => request.json(),
}));

const ctx = { params: Promise.resolve({ sessionId: "sess-1" }) };

const makeRequest = (body: unknown): Request =>
  new Request("http://localhost/api/v1/talk/sess-1/two-hop", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

describe("POST /api/v1/talk/[sessionId]/two-hop", () => {
  beforeEach(() => {
    mockTalkVoiceTwoHop.mockReset();
    mockTalkVoiceTwoHop.mockResolvedValue({
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: null,
      blocked: false,
      blockReason: null,
    });
  });

  it("calls talkVoiceTwoHop with sessionId, question, locale and names", async () => {
    const req = makeRequest({ question: "Who was the card for, and when was that person born?", locale: "en", subjectName: "Mai", namedPersons: ["Thu Hà"], viewerName: "Lan" });
    const res = await POST(req, ctx);
    expect(mockTalkVoiceTwoHop).toHaveBeenCalledTimes(1);
    expect(mockTalkVoiceTwoHop).toHaveBeenCalledWith({ accountId: "actor-1" }, expect.objectContaining({
      sessionId: "sess-1",
      question: "Who was the card for, and when was that person born?",
      locale: "en",
      subjectName: "Mai",
      namedPersons: ["Thu Hà"],
      viewerName: "Lan",
    }));
    expect(res.status).toBe(200);
  });

  it("defaults locale to en when not provided", async () => {
    const req = makeRequest({ question: "What is her name?" });
    await POST(req, ctx);
    expect(mockTalkVoiceTwoHop).toHaveBeenCalledWith({ accountId: "actor-1" }, expect.objectContaining({ locale: "en" }));
  });

  it("returns 400 when question is missing", async () => {
    const req = makeRequest({});
    const res = await POST(req, ctx);
    expect(res.status).toBe(400);
    expect(mockTalkVoiceTwoHop).not.toHaveBeenCalled();
  });

  it("returns 400 when question is empty string", async () => {
    const req = makeRequest({ question: "   " });
    const res = await POST(req, ctx);
    expect(res.status).toBe(400);
    expect(mockTalkVoiceTwoHop).not.toHaveBeenCalled();
  });

  it("returns 400 when body is not an object", async () => {
    const req = new Request("http://localhost/api/v1/talk/sess-1/two-hop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("not-an-object"),
    });
    const res = await POST(req, ctx);
    expect(res.status).toBe(400);
    expect(mockTalkVoiceTwoHop).not.toHaveBeenCalled();
  });
});
