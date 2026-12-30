import {
  abortMultipartUpload,
  bucketName,
  completeMultipartFromListedParts,
  computeObjectSha256,
  createMultipartUpload,
  deleteObjectWithReceipt,
  listUploadParts,
  presignAttachmentGet,
  presignUploadPart,
  promoteQuarantineToOriginal,
  readObjectHead,
  type ListedPart,
} from "@posthumous/storage";
import { ServiceError } from "./errors";

/**
 * The only storage operations the upload services need. A file leaves quarantine after its type check, and the
 * only GET URL is a short download link for someone allowed to open that file.
 */
export type UploadStorage = {
  bucket: () => string;
  createMultipart: (input: {
    bucket: string;
    key: string;
    expectedBytes: number;
    partSizeBytes: number;
    contentType: string;
  }) => Promise<{ uploadId: string }>;
  presignPart: (input: {
    bucket: string;
    key: string;
    uploadId: string;
    partNumber: number;
    contentLength: number;
  }) => Promise<{ url: string }>;
  listParts: (input: { bucket: string; key: string; uploadId: string }) => Promise<ListedPart[]>;
  completeFromListed: (input: { bucket: string; key: string; uploadId: string; expectedBytes: number }) => Promise<void>;
  hashObject: (input: { bucket: string; key: string }) => Promise<{ sha256Hex: string; sizeBytes: number }>;
  abort: (input: { bucket: string; key: string; uploadId: string }) => Promise<void>;
  readHead: (input: { bucket: string; key: string; bytes: number }) => Promise<Uint8Array>;
  /** Copies the quarantined object to the originals prefix and leaves the source. */
  copyToOriginals: (input: { bucket: string; workspaceId: string; uploadId: string; blobId: string }) => Promise<{ destKey: string }>;
  discard: (input: { bucket: string; key: string }) => Promise<void>;
  presignDownload: (input: { bucket: string; key: string; filename: string }) => Promise<{ url: string; expiresInSeconds: number }>;
};

const SIGN_TTL_SECONDS = 15 * 60;
const DOWNLOAD_TTL_SECONDS = 5 * 60;

const production: UploadStorage = {
  bucket: () => bucketName(),
  createMultipart: async (input) => {
    const session = await createMultipartUpload({
      bucket: input.bucket,
      key: input.key,
      expectedBytes: input.expectedBytes,
      partSizeBytes: input.partSizeBytes,
      contentType: input.contentType,
    });
    return { uploadId: session.uploadId };
  },
  presignPart: async (input) => {
    const part = await presignUploadPart({ ...input, expiresInSeconds: SIGN_TTL_SECONDS });
    return { url: part.url };
  },
  listParts: (input) => listUploadParts(input),
  completeFromListed: async (input) => {
    await completeMultipartFromListedParts(input);
  },
  hashObject: (input) => computeObjectSha256(input),
  abort: (input) => abortMultipartUpload(input),
  readHead: (input) => readObjectHead(input),
  copyToOriginals: async (input) => {
    const copied = await promoteQuarantineToOriginal({
      bucket: input.bucket,
      workspaceId: input.workspaceId,
      uploadId: input.uploadId,
      quarantineObjectId: input.blobId,
      blobId: input.blobId,
      keepSource: true,
    });
    return { destKey: copied.destKey };
  },
  discard: async (input) => {
    await deleteObjectWithReceipt(input);
  },
  presignDownload: async (input) => {
    const link = await presignAttachmentGet({ ...input, expiresInSeconds: DOWNLOAD_TTL_SECONDS, contentType: "application/octet-stream" });
    return { url: link.url, expiresInSeconds: link.expiresInSeconds };
  },
};

let injected: UploadStorage | null = null;

/** Tests inject a named fake. Production refuses, so a mock adapter cannot reach a real bucket. */
export function configureUploadStorageForTests(next: UploadStorage | null): void {
  if (process.env.NODE_ENV === "production") throw new ServiceError("invalid", "mock_adapter");
  injected = next;
}

export function uploadStorage(): UploadStorage {
  if (process.env.NODE_ENV === "production" && injected) throw new ServiceError("invalid", "mock_adapter");
  return injected ?? production;
}
