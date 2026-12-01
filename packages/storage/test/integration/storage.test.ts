import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { DeleteObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

const runId = randomUUID();
const ws = randomUUID();
const uploadId = randomUUID();
const extraKeys: string[] = [];

const {
  abortMultipartUpload,
  completeMultipartFromListedParts,
  createMultipartUpload,
  deleteObjectWithReceipt,
  getS3Client,
  presignRangeGet,
  presignSinglePut,
  presignUploadPart,
  probePutIfNoneMatch,
  promoteQuarantineToOriginal,
  quarantineObjectKey,
  resetS3ClientForTests,
  sha256Hex,
  sha256Base64,
  testPrefixKey,
  uuidv7,
  verifyObjectSha256,
} = await import("../../src/index.js");

function testKey(...parts: string[]) {
  return testPrefixKey(runId, ...parts);
}

async function cleanupPrefix() {
  const client = getS3Client();
  const bucket = process.env.STORAGE_BUCKET ?? "posthumousfiles";
  for (const key of extraKeys) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch {
      // already gone
    }
  }
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: `test/${runId}/`, ContinuationToken: token }),
    );
    for (const obj of page.Contents ?? []) {
      if (obj.Key) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

async function putPresigned(
  presigned: Awaited<ReturnType<typeof presignSinglePut>>,
  body: Buffer,
  checksumOverride?: string,
) {
  const headers = { ...presigned.headers };
  if (checksumOverride) headers["x-amz-checksum-sha256"] = checksumOverride;
  const res = await fetch(presigned.url, { method: "PUT", headers, body: new Uint8Array(body) });
  return res;
}

// CI holds only Neon test + Upstash secrets; locally a missing endpoint is a hard failure.
const configured = Boolean(process.env.AWS_ENDPOINT_URL_S3);
if (!configured && !process.env.CI) throw new Error("AWS_ENDPOINT_URL_S3 required");

describe.skipIf(!configured)("neon object storage integration", () => {
  afterAll(async () => {
    await cleanupPrefix();
    resetS3ClientForTests();
  });

  it("single PUT succeeds with matching checksum and rejects bad checksum", async () => {
    const body = Buffer.from(`single-put-${runId}`);
    const key = testKey("single.put");
    const checksum = sha256Hex(body);
    const presigned = await presignSinglePut({ key, contentLength: body.length, checksumSha256Hex: checksum, expiresInSeconds: 600 });
    const ok = await putPresigned(presigned, body);
    expect(ok.status).toBeGreaterThanOrEqual(200);
    expect(ok.status).toBeLessThan(300);
    await verifyObjectSha256({ key, expectedSha256Hex: checksum });

    const body2 = Buffer.from(`bad-checksum-${runId}`);
    const key2 = testKey("single.bad");
    const presigned2 = await presignSinglePut({
      key: key2,
      contentLength: body2.length,
      checksumSha256Hex: sha256Hex(body2),
    });
    const bad = await putPresigned(presigned2, body2, sha256Base64(Buffer.alloc(32)));
    expect(bad.status).toBeGreaterThanOrEqual(400);
  });

  it("multipart completes via ListParts and server-side hash matches", async () => {
    const part1 = Buffer.alloc(5 * 1024 * 1024, 0xab);
    const part2 = Buffer.from(`part2-${runId}`);
    const payload = Buffer.concat([part1, part2]);
    const expectedHash = sha256Hex(payload);
    const key = testKey("multipart.bin");
    const session = await createMultipartUpload({
      key,
      expectedBytes: payload.length,
      partSizeBytes: part1.length,
    });

    const p1 = await presignUploadPart({
      bucket: session.bucket,
      key: session.key,
      uploadId: session.uploadId,
      partNumber: 1,
      contentLength: part1.length,
    });
    const r1 = await fetch(p1.url, { method: "PUT", headers: { "Content-Length": String(part1.length) }, body: part1 });
    expect(r1.status).toBeGreaterThanOrEqual(200);
    expect(r1.status).toBeLessThan(300);

    const p2 = await presignUploadPart({
      bucket: session.bucket,
      key: session.key,
      uploadId: session.uploadId,
      partNumber: 2,
      contentLength: part2.length,
    });
    const r2 = await fetch(p2.url, { method: "PUT", headers: { "Content-Length": String(part2.length) }, body: part2 });
    expect(r2.status).toBeGreaterThanOrEqual(200);
    expect(r2.status).toBeLessThan(300);

    await completeMultipartFromListedParts({
      bucket: session.bucket,
      key: session.key,
      uploadId: session.uploadId,
      expectedBytes: payload.length,
      ifNoneMatch: true,
    });

    await verifyObjectSha256({ key, expectedSha256Hex: expectedHash });
  });

  it("range GET returns exact bytes", async () => {
    const body = Buffer.from(`range-${runId}-${"x".repeat(200)}`);
    const key = testKey("range.bin");
    const checksum = sha256Hex(body);
    const presigned = await presignSinglePut({ key, contentLength: body.length, checksumSha256Hex: checksum });
    await putPresigned(presigned, body);

    const client = getS3Client();
    const bucket = process.env.STORAGE_BUCKET ?? "posthumousfiles";
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const ranged = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-9" }),
    );
    const chunks: Buffer[] = [];
    for await (const c of ranged.Body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(c));
    expect(Buffer.concat(chunks)).toEqual(body.subarray(0, 10));
  });

  it("promote copies quarantine to originals and deletes source", async () => {
    const body = Buffer.from(`promote-${runId}`);
    const blobId = uuidv7();
    const objectId = uuidv7();
    const qKey = quarantineObjectKey(ws, uploadId, objectId);
    extraKeys.push(qKey);
    const checksum = sha256Hex(body);
    const presigned = await presignSinglePut({ key: qKey, contentLength: body.length, checksumSha256Hex: checksum });
    await putPresigned(presigned, body);

    const promoted = await promoteQuarantineToOriginal({
      workspaceId: ws,
      uploadId,
      quarantineObjectId: objectId,
      blobId,
    });
    extraKeys.push(promoted.destKey);

    const client = getS3Client();
    const bucket = process.env.STORAGE_BUCKET ?? "posthumousfiles";
    const { HeadObjectCommand } = await import("@aws-sdk/client-s3");
    await expect(client.send(new HeadObjectCommand({ Bucket: bucket, Key: qKey }))).rejects.toBeTruthy();
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: promoted.destKey }));
    expect(head.ContentLength).toBe(body.length);
  });

  it("presigned GET expires", async () => {
    const body = Buffer.from(`expire-get-${runId}`);
    const key = testKey("expire-get.bin");
    const checksum = sha256Hex(body);
    const put = await presignSinglePut({ key, contentLength: body.length, checksumSha256Hex: checksum });
    await putPresigned(put, body);
    const get = await presignRangeGet({ key, expiresInSeconds: 1 });
    await new Promise((r) => setTimeout(r, 1500));
    const res = await fetch(get.url);
    expect(res.status).toBe(403);
  });

  it("records immutability probe (IfNoneMatch)", async () => {
    const key = testKey("immutability-probe");
    const probe = await probePutIfNoneMatch({ key });
    expect(probe).toBeDefined();
    await deleteObjectWithReceipt({ key });
  });
});