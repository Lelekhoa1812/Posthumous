"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import forms from "@/components/app/forms.module.css";
import { Button } from "@/components/ui/button";
import type { UploadsCopy } from "@/lib/i18n/uploads";
import { MAX_BROWSER_UPLOAD_BYTES, kindForMime, missingParts, partRange, resumeKey } from "./upload-plan";

type Stored = { uploadId: string; assetId: string; partSizeBytes: number; expectedBytes: number };
type Listed = { partNumber: number; etag: string; size: number };
type Phase = "idle" | "uploading" | "completing" | "error" | "cancelled";
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const BATCH = 4;

async function call<T>(method: "GET" | "POST", url: string, body?: unknown, key?: string): Promise<Result<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(key ? { "idempotency-key": key } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "network" };
  }
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const code = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : "failed";
    return { ok: false, error: code };
  }
  return { ok: true, data: data as T };
}

function readStored(key: string): Stored | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: Stored | null): void {
  try {
    if (value) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage can be blocked. The upload still works; resuming after a reload just starts again.
  }
}

export function ResumableUpload({ subjectId, copy, locale }: { subjectId: string; copy: UploadsCopy; locale: "en" | "vi" }) {
  const router = useRouter();
  const ids = useId();
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [resumed, setResumed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Set when the keeper cancels during a run, so the part loop stops at the next part.
  const cancelRequested = useRef(false);

  const tooLarge = file !== null && file.size > MAX_BROWSER_UPLOAD_BYTES;
  const busy = phase === "uploading" || phase === "completing";

  function fail(code: string) {
    setPhase("error");
    setMessage(code === "unauthenticated" ? copy.sessionEnded : code === "type_not_allowed" ? copy.typeNotAllowed : copy.error);
  }

  async function run(selected: File) {
    const storageKey = resumeKey(subjectId, selected);
    setPhase("uploading");
    setMessage(null);

    let stored = readStored(storageKey);
    if (!stored) {
      const opened = await call<{ uploadId: string; assetId: string; partSizeBytes: number }>(
        "POST",
        `/api/v1/memorials/${subjectId}/uploads`,
        {
          subjectId,
          kind: kindForMime(selected.type),
          filename: selected.name.slice(0, 255),
          expectedBytes: selected.size,
          declaredMime: selected.type || "application/octet-stream",
          rightsAssertion: copy.rightsStatement,
          declaredPurpose: "archive",
        },
        storageKey.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 128),
      );
      if (!opened.ok) return fail(opened.error);
      stored = {
        uploadId: opened.data.uploadId,
        assetId: opened.data.assetId,
        partSizeBytes: opened.data.partSizeBytes,
        expectedBytes: selected.size,
      };
      writeStored(storageKey, stored);
    } else {
      setResumed(true);
    }
    const { uploadId, assetId, partSizeBytes, expectedBytes } = stored;

    const before = await call<{ parts: Listed[] }>("GET", `/api/v1/uploads/${uploadId}/parts`);
    if (!before.ok) {
      if (before.error === "conflict" || before.error === "not_found") writeStored(storageKey, null);
      return fail(before.error);
    }
    const todo = missingParts(expectedBytes, partSizeBytes, before.data.parts);
    const total = Math.ceil(expectedBytes / partSizeBytes);
    setProgress({ sent: total - todo.length, total });

    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const signed = await call<{ parts: Array<{ partNumber: number; url: string }> }>(
        "POST",
        `/api/v1/uploads/${uploadId}/parts`,
        { partNumbers: batch },
      );
      if (!signed.ok) return fail(signed.error);
      for (const part of signed.data.parts) {
        if (cancelRequested.current) return undefined;
        const { start, end } = partRange(expectedBytes, partSizeBytes, part.partNumber);
        let put: Response;
        try {
          put = await fetch(part.url, { method: "PUT", body: selected.slice(start, end) });
        } catch {
          return fail("network");
        }
        if (!put.ok) return fail("put_failed");
        setProgress((p) => (p ? { ...p, sent: Math.min(p.total, p.sent + 1) } : p));
      }
    }

    setPhase("completing");
    // Completion lists the parts from the server, so a client never has to read the PUT ETag header.
    const after = await call<{ parts: Listed[] }>("GET", `/api/v1/uploads/${uploadId}/parts`);
    if (!after.ok) return fail(after.error);
    const done = await call<{ id: string }>(
      "POST",
      `/api/v1/uploads/${uploadId}/complete`,
      { parts: after.data.parts.map((p) => ({ partNumber: p.partNumber, etag: p.etag })) },
    );
    if (!done.ok) return fail(done.error);
    writeStored(storageKey, null);
    router.push(`/app/m/${subjectId}/uploads/${assetId}`);
  }

  async function cancel() {
    if (!file) return;
    cancelRequested.current = true;
    const storageKey = resumeKey(subjectId, file);
    const stored = readStored(storageKey);
    if (stored) {
      const aborted = await call("POST", `/api/v1/uploads/${stored.uploadId}/abort`, {});
      if (!aborted.ok && aborted.error !== "conflict") return fail(aborted.error);
      writeStored(storageKey, null);
    }
    setPhase("cancelled");
    setProgress(null);
    setMessage(copy.cancelled);
  }

  return (
    <form
      className={forms.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!file) return;
        if (!rights) return setMessage(copy.needRights);
        if (tooLarge) return setMessage(copy.tooLarge);
        cancelRequested.current = false;
        void run(file);
      }}
      lang={locale === "vi" ? "vi" : "en"}
    >
      <div className={forms.fieldset}>
        <label htmlFor={`${ids}-file`} className={forms.legend}>
          {copy.chooseFile}
        </label>
        <input
          id={`${ids}-file`}
          type="file"
          disabled={busy}
          onChange={(event) => {
            setFile(event.currentTarget.files?.[0] ?? null);
            setPhase("idle");
            setMessage(null);
            setProgress(null);
            setResumed(false);
          }}
        />
      </div>
      <label htmlFor={`${ids}-rights`} className={forms.choices}>
        <input id={`${ids}-rights`} type="checkbox" checked={rights} disabled={busy} onChange={(e) => setRights(e.currentTarget.checked)} />
        {copy.rightsLabel}
      </label>
      {resumed ? <p role="status">{copy.resuming}</p> : null}
      {progress ? (
        <p role="status" aria-live="polite">
          {busy && phase === "completing" ? copy.completing : copy.progress(progress.sent, progress.total)}
        </p>
      ) : null}
      {message ? <p role="alert">{message}</p> : null}
      <div>
        <Button type="submit" disabled={!file || busy}>
          {phase === "error" ? copy.retry : busy ? copy.uploading : copy.start}
        </Button>
        {busy || (phase === "error" && file) ? (
          <Button type="button" variant="ghost" onClick={() => void cancel()}>
            {copy.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
