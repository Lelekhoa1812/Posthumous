import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_PART_BYTES } from "@posthumous/storage";
import { ServiceError } from "../../src/errors";
import { partSizeFor, planParts, claimedPartsMatchListed, DEFAULT_PART_BYTES } from "../../src/upload-plan";

/**
 * Named mocks (AGENTS.md invariant 8): `@posthumous/db` is replaced with an in-memory fake transaction,
 * the ABAC context is replaced with named role fakes, and object storage is replaced with the
 * `FakeUploadStorage` port. Nothing here touches a database or a bucket.
 */
const WS = "00000000-0000-4000-8000-0000000008a1";
const SUBJECT = "00000000-0000-4000-8000-0000000008a2";
const CONTRIBUTOR = "00000000-0000-4000-8000-0000000008b1";
const OTHER = "00000000-0000-4000-8000-0000000008b2";
const LISTENER = "00000000-0000-4000-8000-0000000008b3";
const SHA = "a".repeat(64);
const MIB = 1024 * 1024;

type Row = Record<string, unknown>;
let tables: { uploads: Row[]; assets: Row[]; blobs: Row[]; audiences: Row[] };
const mocks = vi.hoisted(() => ({
  roles: {} as Record<string, string[]>,
  storage: null as unknown,
  forbidAbac: false,
}));

function resetTables(): void {
  tables = { uploads: [], assets: [], blobs: [], audiences: [] };
}

function fakeTx() {
  const store = tables as unknown as Record<string, Row[] | undefined>;
  const matches = (row: Row, filters: Array<[string, unknown]>) => filters.every(([c, v]) => row[c] === v);
  return {
    selectFrom(table: string) {
      const filters: Array<[string, unknown]> = [];
      const q = {
        selectAll: () => q,
        select: () => q,
        where(col: string, _op: string, val: unknown) {
          filters.push([col, val]);
          return q;
        },
        executeTakeFirst: async () => (store[table] ?? []).find((r) => matches(r, filters)),
        executeTakeFirstOrThrow: async () => {
          const found = (store[table] ?? []).find((r) => matches(r, filters));
          if (!found) throw new Error(`no row in ${table}`);
          return found;
        },
        execute: async () => (store[table] ?? []).filter((r) => matches(r, filters)),
      };
      return q;
    },
    insertInto(table: string) {
      return {
        values(row: Row) {
          return {
            execute: async () => {
              (store[table] ??= []).push({ ...row });
            },
          };
        },
      };
    },
    updateTable(table: string) {
      const filters: Array<[string, unknown]> = [];
      let patch: Row = {};
      const q = {
        set(p: Row) {
          patch = p;
          return q;
        },
        where(col: string, _op: string, val: unknown) {
          filters.push([col, val]);
          return q;
        },
        execute: async () => {
          for (const row of store[table] ?? []) if (matches(row, filters)) Object.assign(row, patch);
        },
      };
      return q;
    },
  };
}

/** Named mock for the database function: it writes the fake blob row as `app.record_upload_digest` would. */
vi.mock("../../src/upload-digest", () => ({
  recordUploadDigest: async (_tx: unknown, uploadId: string, sha256: string, sizeBytes: number) => {
    const upload = tables.uploads.find((row) => row.id === uploadId);
    const blob = tables.blobs.find((row) => row.id === upload?.blob_id);
    if (!blob) return false;
    Object.assign(blob, { sha256, size_bytes: sizeBytes });
    return true;
  },
}));

/** Named mock for the completion claim: one holder at a time, like the conditional update in `upload-claim`. */
vi.mock("../../src/upload-claim", () => ({
  claimCompletion: async (_tx: unknown, uploadId: string) => {
    const upload = tables.uploads.find((row) => row.id === uploadId);
    if (!upload || upload.completing_at) return false;
    upload.completing_at = new Date();
    return true;
  },
  releaseCompletion: async (_tx: unknown, uploadId: string) => {
    const upload = tables.uploads.find((row) => row.id === uploadId);
    if (upload) upload.completing_at = null;
  },
}));

let openTransactions = 0;

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  return {
    ...actual,
    sql: () => ({ execute: async () => ({ rows: [] }) }),
    withActor: async (_actor: unknown, fn: (tx: unknown) => unknown) => {
      openTransactions += 1;
      try {
        return await fn(fakeTx());
      } finally {
        openTransactions -= 1;
      }
    },
  };
});

vi.mock("../../src/abac-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/abac-context")>();
  return {
    ...actual,
    buildAbacBundle: async (_tx: unknown, accountId: string) => ({
      actor: { roles: mocks.roles[accountId] ?? [] },
      resource: { workspaceId: WS },
      context: {},
    }),
    requireAbac: async () => {
      if (mocks.forbidAbac) throw new ServiceError("forbidden", "abac_denied");
      return { workspaceId: WS, policyEpoch: 1 };
    },
  };
});

const { createUpload, listUploadParts, signUploadParts, completeUpload, abortUpload, getAssetStatus } = await import(
  "../../src/uploads"
);
const { configureUploadStorageForTests } = await import("../../src/upload-storage");
type UploadStorage = Parameters<typeof configureUploadStorageForTests>[0] extends infer T ? Exclude<T, null> : never;

type FakeStorage = {
  bucket: () => string;
  createMultipart: ReturnType<typeof vi.fn>;
  presignPart: ReturnType<typeof vi.fn>;
  listParts: ReturnType<typeof vi.fn>;
  completeFromListed: ReturnType<typeof vi.fn>;
  hashObject: ReturnType<typeof vi.fn>;
  abort: ReturnType<typeof vi.fn>;
};

function fakeStorage(): FakeStorage {
  return {
    bucket: () => "test-bucket",
    createMultipart: vi.fn(async () => ({ uploadId: "s3-upload-1" })),
    presignPart: vi.fn(async ({ partNumber, contentLength }: { partNumber: number; contentLength: number }) => ({
      url: `https://signed.example/part/${partNumber}?len=${contentLength}`,
    })),
    listParts: vi.fn(async () => []),
    completeFromListed: vi.fn(async () => undefined),
    hashObject: vi.fn(async () => ({ sha256Hex: SHA, sizeBytes: 2 * DEFAULT_PART_BYTES + 1 })),
    abort: vi.fn(async () => undefined),
  };
}

const CONTRIB_ACTOR = { accountId: CONTRIBUTOR, traceId: "00000000-0000-4000-8000-0000000008c1" };
const OTHER_ACTOR = { accountId: OTHER, traceId: "00000000-0000-4000-8000-0000000008c2" };
const LISTENER_ACTOR = { accountId: LISTENER, traceId: "00000000-0000-4000-8000-0000000008c3" };

const EXPECTED = 2 * DEFAULT_PART_BYTES + 1; // three parts: two full, one 1-byte tail

function intentBody(overrides: Record<string, unknown> = {}) {
  return {
    subjectId: SUBJECT,
    kind: "AUDIO",
    filename: "kitchen-story.m4a",
    expectedBytes: EXPECTED,
    declaredMime: "audio/mp4",
    rightsAssertion: "The keeper confirmed these words may be kept for the family.",
    declaredPurpose: "archive",
    ...overrides,
  };
}

async function openUpload(storage: FakeStorage) {
  return createUpload(CONTRIB_ACTOR, SUBJECT, intentBody());
}

beforeEach(() => {
  resetTables();
  mocks.roles = { [CONTRIBUTOR]: ["CONTRIBUTOR"], [OTHER]: ["CONTRIBUTOR"], [LISTENER]: ["LISTENER"] };
  mocks.forbidAbac = false;
  const storage = fakeStorage();
  mocks.storage = storage;
  configureUploadStorageForTests(storage as unknown as UploadStorage);
});

describe("upload plan (pure)", () => {
  it("uses the 8 MiB default part size and never goes below the 5 MiB S3 minimum", () => {
    expect(DEFAULT_PART_BYTES).toBe(8 * MIB);
    expect(DEFAULT_PART_BYTES).toBeGreaterThanOrEqual(MIN_PART_BYTES);
    expect(partSizeFor(1)).toBe(DEFAULT_PART_BYTES);
  });

  it("grows the part size only when the default would exceed 10,000 parts", () => {
    const huge = 2_147_483_648 * 10; // beyond the 2 GiB schema cap, still must stay within 10,000 parts
    const size = partSizeFor(huge);
    expect(Math.ceil(huge / size)).toBeLessThanOrEqual(10_000);
    expect(size % MIB).toBe(0);
  });

  it("plans full parts followed by a smaller tail", () => {
    const plan = planParts(EXPECTED, DEFAULT_PART_BYTES);
    expect(plan.count).toBe(3);
    expect(plan.sizeOf(1)).toBe(DEFAULT_PART_BYTES);
    expect(plan.sizeOf(2)).toBe(DEFAULT_PART_BYTES);
    expect(plan.sizeOf(3)).toBe(1);
    expect(() => plan.sizeOf(4)).toThrow();
  });

  it("matches client-claimed parts to the listed server parts by number and ETag, ignoring quotes", () => {
    const listed = [
      { partNumber: 1, etag: '"abc"', size: 8 },
      { partNumber: 2, etag: "def", size: 8 },
    ];
    expect(claimedPartsMatchListed([{ partNumber: 1, etag: "abc" }, { partNumber: 2, etag: '"def"' }], listed)).toBe(true);
    expect(claimedPartsMatchListed([{ partNumber: 1, etag: "abc" }], listed)).toBe(false);
    expect(claimedPartsMatchListed([{ partNumber: 1, etag: "zzz" }, { partNumber: 2, etag: "def" }], listed)).toBe(false);
  });
});

describe("createUpload", () => {
  it("opens a quarantine blob, an uploading asset and an OPEN upload, and starts a multipart upload", async () => {
    const storage = mocks.storage as FakeStorage;
    const res = await openUpload(storage);

    expect(res).toMatchObject({ partSizeBytes: DEFAULT_PART_BYTES, requestId: expect.any(String) });
    expect(tables.blobs).toHaveLength(1);
    const blob = tables.blobs[0]!;
    expect(blob).toMatchObject({ state: "PENDING", uploader_account_id: CONTRIBUTOR, sha256: null });
    expect(String(blob.object_key)).toContain("quarantine/");
    expect(tables.assets[0]).toMatchObject({ state: "UPLOADING", uploader_id: CONTRIBUTOR, original_blob_id: blob.id });
    expect(tables.uploads[0]).toMatchObject({ state: "OPEN", s3_upload_id: "s3-upload-1", created_by: CONTRIBUTOR });
    expect(storage.createMultipart).toHaveBeenCalledWith(
      expect.objectContaining({ key: blob.object_key, expectedBytes: EXPECTED, partSizeBytes: DEFAULT_PART_BYTES }),
    );
  });

  it("refuses a listener and writes nothing, not even an object", async () => {
    const storage = mocks.storage as FakeStorage;
    mocks.roles[LISTENER] = ["LISTENER"];
    await expect(createUpload(LISTENER_ACTOR, SUBJECT, intentBody())).rejects.toMatchObject({ code: "forbidden" });
    expect(tables.uploads).toHaveLength(0);
    expect(tables.blobs).toHaveLength(0);
    expect(storage.createMultipart).not.toHaveBeenCalled();
  });

  it("refuses when ABAC denies the contribute action", async () => {
    mocks.forbidAbac = true;
    await expect(openUpload(mocks.storage as FakeStorage)).rejects.toMatchObject({ code: "forbidden" });
    expect(tables.uploads).toHaveLength(0);
  });

  it("refuses an audience that belongs to another memorial, before any object is opened", async () => {
    const foreign = "00000000-0000-4000-8000-0000000008d1";
    tables.audiences.push({ id: foreign, subject_id: "00000000-0000-4000-8000-0000000008ff", status: "ACTIVE" });
    await expect(createUpload(CONTRIB_ACTOR, SUBJECT, intentBody({ audienceId: foreign }))).rejects.toMatchObject({ code: "invalid" });
    expect(tables.uploads).toHaveLength(0);
    expect((mocks.storage as FakeStorage).createMultipart).not.toHaveBeenCalled();
  });

  it("accepts an active audience of this memorial", async () => {
    const own = "00000000-0000-4000-8000-0000000008d2";
    tables.audiences.push({ id: own, subject_id: SUBJECT, status: "ACTIVE" });
    await createUpload(CONTRIB_ACTOR, SUBJECT, intentBody({ audienceId: own }));
    expect(tables.assets[0]).toMatchObject({ audience_id: own });
  });

  it("rejects a malformed body before any side effect", async () => {
    await expect(createUpload(CONTRIB_ACTOR, SUBJECT, intentBody({ expectedBytes: -1 }))).rejects.toThrow();
    expect((mocks.storage as FakeStorage).createMultipart).not.toHaveBeenCalled();
  });
});

describe("signUploadParts and listUploadParts (resume)", () => {
  it("signs PUT URLs only for in-range parts, with each part's exact length", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId } = await openUpload(storage);
    const res = await signUploadParts(CONTRIB_ACTOR, uploadId, { uploadId, partNumbers: [3, 1] });

    expect(res.parts.map((p) => p.partNumber)).toEqual([3, 1]);
    expect(storage.presignPart).toHaveBeenCalledWith(expect.objectContaining({ partNumber: 3, contentLength: 1 }));
    expect(storage.presignPart).toHaveBeenCalledWith(expect.objectContaining({ partNumber: 1, contentLength: DEFAULT_PART_BYTES }));
  });

  it("refuses a part number past the planned count", async () => {
    const { uploadId } = await openUpload(mocks.storage as FakeStorage);
    await expect(signUploadParts(CONTRIB_ACTOR, uploadId, { uploadId, partNumbers: [4] })).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("refuses to sign for another account's upload", async () => {
    const { uploadId } = await openUpload(mocks.storage as FakeStorage);
    await expect(signUploadParts(OTHER_ACTOR, uploadId, { uploadId, partNumbers: [1] })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("lists the parts the server already holds, without any URL, so a resumed client can skip them", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId } = await openUpload(storage);
    storage.listParts.mockResolvedValueOnce([{ partNumber: 1, etag: '"e1"', size: DEFAULT_PART_BYTES }]);
    const res = await listUploadParts(CONTRIB_ACTOR, uploadId);
    expect(res.parts).toEqual([{ partNumber: 1, etag: '"e1"', size: DEFAULT_PART_BYTES }]);
    expect(JSON.stringify(res)).not.toContain("https://");
  });
});

describe("completeUpload", () => {
  async function uploadAndClaim(storage: FakeStorage) {
    const { uploadId } = await openUpload(storage);
    storage.listParts.mockResolvedValue([
      { partNumber: 1, etag: '"e1"', size: DEFAULT_PART_BYTES },
      { partNumber: 2, etag: '"e2"', size: DEFAULT_PART_BYTES },
      { partNumber: 3, etag: '"e3"', size: 1 },
    ]);
    return {
      uploadId,
      parts: [
        { partNumber: 1, etag: "e1" },
        { partNumber: 2, etag: "e2" },
        { partNumber: 3, etag: "e3" },
      ],
    };
  }

  it("computes the SHA-256 on the server, records it on the blob, and returns the workflow target", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    const res = await completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts });

    expect(storage.completeFromListed).toHaveBeenCalledWith(expect.objectContaining({ expectedBytes: EXPECTED }));
    expect(storage.hashObject).toHaveBeenCalledTimes(1);
    expect(tables.blobs[0]).toMatchObject({ sha256: SHA, size_bytes: EXPECTED });
    expect(tables.uploads[0]).toMatchObject({ state: "COMPLETED" });
    expect(res).toMatchObject({
      workspaceId: WS,
      subjectId: SUBJECT,
      uploadId,
      asset: { id: tables.assets[0]!.id, state: "UPLOADING", contentSha256: SHA, subjectId: SUBJECT },
    });
  });

  it("trusts the stored object, not the client: a client-supplied checksum field is rejected by the schema", async () => {
    const { uploadId, parts } = await uploadAndClaim(mocks.storage as FakeStorage);
    await expect(
      completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts, sha256: "b".repeat(64) } as never),
    ).rejects.toThrow();
    expect(tables.uploads[0]).toMatchObject({ state: "OPEN" });
  });

  it("refuses when claimed ETags do not match the server's parts, and completes nothing", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId } = await uploadAndClaim(storage);
    const parts = [
      { partNumber: 1, etag: "e1" },
      { partNumber: 2, etag: "forged" },
      { partNumber: 3, etag: "e3" },
    ];
    await expect(completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts })).rejects.toMatchObject({ code: "invalid" });
    expect(storage.completeFromListed).not.toHaveBeenCalled();
    expect(tables.uploads[0]).toMatchObject({ state: "OPEN" });
  });

  it("refuses when the server holds fewer bytes than declared", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    storage.completeFromListed.mockRejectedValueOnce(new Error("multipart size mismatch: listed=1 expected=3"));
    await expect(completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts })).rejects.toMatchObject({ code: "invalid" });
    expect(tables.uploads[0]).toMatchObject({ state: "OPEN" });
    expect(tables.blobs[0]).toMatchObject({ sha256: null });
  });

  it("reads the stored object once when two completions arrive together", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    const results = await Promise.allSettled([
      completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts }),
      completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts }),
    ]);
    expect(storage.hashObject).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "conflict", message: "upload_completing" } });
  });

  it("lets a later attempt in after a failed one", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    storage.hashObject.mockRejectedValueOnce(new Error("network"));
    await expect(completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts })).rejects.toMatchObject({ code: "invalid" });
    await completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts });
    expect(tables.uploads[0]).toMatchObject({ state: "COMPLETED" });
  });

  it("assembles and hashes the object with no database transaction open", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    const open: number[] = [];
    storage.completeFromListed.mockImplementationOnce(async () => void open.push(openTransactions));
    storage.hashObject.mockImplementationOnce(async () => {
      open.push(openTransactions);
      return { sha256Hex: SHA, sizeBytes: EXPECTED };
    });
    await completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts });
    expect(open).toEqual([0, 0]);
  });

  it("finishes on a retry when the object was assembled but not recorded", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    storage.listParts.mockRejectedValueOnce(new Error("NoSuchUpload"));
    const res = await completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts });
    expect(res.asset.contentSha256).toBe(SHA);
    expect(storage.completeFromListed).not.toHaveBeenCalled();
  });

  it("is idempotent for an already completed upload and returns the same asset", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    await completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts });
    const again = await completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts });
    expect(again).toMatchObject({ uploadId, asset: { state: "UPLOADING", contentSha256: SHA } });
    expect(storage.completeFromListed).toHaveBeenCalledTimes(1);
  });

  it("refuses an expired upload", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId, parts } = await uploadAndClaim(storage);
    tables.uploads[0]!.expires_at = new Date(Date.now() - 1000);
    await expect(completeUpload(CONTRIB_ACTOR, uploadId, { uploadId, parts })).rejects.toMatchObject({ code: "conflict" });
    expect(storage.completeFromListed).not.toHaveBeenCalled();
  });
});

describe("getAssetStatus", () => {
  it("shows the uploader the asset state and never any object key or bytes", async () => {
    const { uploadId } = await openUpload(mocks.storage as FakeStorage);
    const assetId = tables.assets[0]!.id as string;
    const res = await getAssetStatus(CONTRIB_ACTOR, SUBJECT, assetId);
    expect(res).toMatchObject({ id: assetId, subjectId: SUBJECT, state: "UPLOADING", contentSha256: null });
    expect(JSON.stringify(res)).not.toContain("quarantine/");
    expect(uploadId).toBeTruthy();
  });

  it("lets a reviewer see the state of an asset they did not upload", async () => {
    await openUpload(mocks.storage as FakeStorage);
    const assetId = tables.assets[0]!.id as string;
    mocks.roles[OTHER] = ["REVIEWER"];
    await expect(getAssetStatus(OTHER_ACTOR, SUBJECT, assetId)).resolves.toMatchObject({ id: assetId });
  });

  it("hides the asset from another contributor and from a listener", async () => {
    await openUpload(mocks.storage as FakeStorage);
    const assetId = tables.assets[0]!.id as string;
    await expect(getAssetStatus(OTHER_ACTOR, SUBJECT, assetId)).rejects.toMatchObject({ code: "not_found" });
    await expect(getAssetStatus(LISTENER_ACTOR, SUBJECT, assetId)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("abortUpload", () => {
  it("aborts the multipart upload and fails the asset without touching any other row", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId } = await openUpload(storage);
    const res = await abortUpload(CONTRIB_ACTOR, uploadId);
    expect(res).toMatchObject({ uploadId, state: "ABORTED" });
    expect(storage.abort).toHaveBeenCalledWith(expect.objectContaining({ uploadId: "s3-upload-1" }));
    expect(tables.uploads[0]).toMatchObject({ state: "ABORTED" });
    expect(tables.assets[0]).toMatchObject({ state: "FAILED", failure_code: "upload_aborted" });
  });

  it("refuses to abort a completed upload", async () => {
    const storage = mocks.storage as FakeStorage;
    const { uploadId } = await openUpload(storage);
    tables.uploads[0]!.state = "COMPLETED";
    await expect(abortUpload(CONTRIB_ACTOR, uploadId)).rejects.toMatchObject({ code: "conflict" });
    expect(storage.abort).not.toHaveBeenCalled();
  });

  it("never promotes quarantine or exposes a download in the upload service source", () => {
    const source = readFileSync(resolve(__dirname, "../../src/uploads.ts"), "utf8");
    expect(source).not.toContain("promoteQuarantineToOriginal");
    expect(source).not.toMatch(/getSignedUrl|presignAttachmentGet|GetObjectCommand/);
  });
});
