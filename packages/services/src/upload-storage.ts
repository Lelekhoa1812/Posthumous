import {
  abortMultipartUpload,
  bucketName,
  completeMultipartFromListedParts,
  computeObjectSha256,
  createMultipartUpload,
  listUploadParts,
  presignUploadPart,
  type ListedPart,
} from "@posthumous/storage";
import { ServiceError } from "./errors";

/**
 * The only storage operations the upload service needs. It never reads object bytes back to a client,
 * never promotes a quarantined object and never issues a GET URL.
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
};

const SIGN_TTL_SECONDS = 15 * 60;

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
