"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { TalkAnswerView, TalkLine, TalkSafety, TalkSource, TalkSourceDetail } from "@posthumous/contracts";
import { Monogram } from "@/components/app/monogram";
import { TALK_TERMINAL_CODES, talkCopy, type TalkLocale } from "@/lib/i18n/talk";
import styles from "./talk.module.css";

type Phase = "opening" | "open-failed" | "ready" | "listening" | "thinking" | "closed" | "goodbye";

type Exchange = {
  requestId: string;
  asked: string;
  status: "waiting" | "answered" | "failed";
  code: string | null;
  lines: TalkLine[];
  safety: TalkSafety;
  suggestions: TalkAnswerView["suggestions"];
};

type Props = {
  subjectId: string;
  displayName: string;
  deceased: boolean;
  locale: TalkLocale;
};

/** Random UUID v4. Falls back to getRandomValues where randomUUID needs a secure context. */
function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseSse(buffer: string): { events: { event: string; data: string }[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: { event: string; data: string }[] = [];
  for (const part of parts) {
    if (!part || part.startsWith(":")) continue;
    let event = "message";
    const data: string[] = [];
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    }
    if (data.length > 0) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

/** Quiet styling for system and gap lines. A crisis answer is never quiet. */
function isQuiet(line: TalkLine, safety: TalkSafety): boolean {
  if (safety === "CRISIS") return false;
  return line.kind === "UNKNOWN" || line.kind === "SYSTEM" || line.voice === "TEXT_ONLY";
}

export function TalkRoom({ subjectId, displayName, deceased, locale }: Props) {
  const copy = talkCopy(locale);
  const askId = useId();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backRef = useRef<HTMLAnchorElement>(null);
  const turnAbort = useRef<AbortController | null>(null);
  const turnSeq = useRef(0);
  const sheetSeq = useRef(0);
  const holding = useRef(false);
  const discardAudio = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stopTimer = useRef<number | null>(null);
  /** The unsent draft and its request id. Kept until the server accepts it, so a retry is the same turn. */
  const unsent = useRef<{ text: string; requestId: string } | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("opening");
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [issue, setIssue] = useState<string | null>(null);
  const [closedCode, setClosedCode] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sheet, setSheet] = useState<TalkSourceDetail | null>(null);
  const [sheetNote, setSheetNote] = useState("");

  // Open the room. The effect is guarded by an AbortController, and the server reuses the open session,
  // so React Strict Mode's second run does not leave an orphan session behind.
  useEffect(() => {
    const controller = new AbortController();
    const failOpen = (code: string) => {
      if (controller.signal.aborted) return;
      if (TALK_TERMINAL_CODES.has(code)) {
        setClosedCode(code);
        setPhase("closed");
        return;
      }
      setIssue(code);
      setPhase("open-failed");
    };
    setPhase("opening");
    setIssue(null);
    setNote("");
    void (async () => {
      try {
        const response = await fetch(`/api/v1/memorials/${subjectId}/talk`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ locale }),
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as { sessionId?: string; error?: string } | null;
        if (controller.signal.aborted) return;
        if (!response.ok || !body?.sessionId) {
          failOpen(body?.error ?? "network");
          return;
        }
        setSessionId(body.sessionId);
        setPhase("ready");
      } catch {
        failOpen("network");
      }
    })();
    return () => controller.abort();
  }, [subjectId, locale, attempt]);

  useEffect(() => {
    discardAudio.current = false;
    return () => {
      discardAudio.current = true;
      turnAbort.current?.abort();
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
    };
  }, []);

  useEffect(() => {
    if (phase === "goodbye") backRef.current?.focus();
  }, [phase]);

  async function stopTurn() {
    const controller = turnAbort.current;
    turnAbort.current = null;
    turnSeq.current += 1;
    controller?.abort();
    setExchanges((prev) => prev.map((item) => (item.status === "waiting" ? { ...item, status: "failed", code: "turn_cancelled" } : item)));
    if (sessionId) await fetch(`/api/v1/talk/${sessionId}/cancel`, { method: "POST" }).catch(() => undefined);
    setIssue("turn_cancelled");
    setPhase("ready");
  }

  /** Send one question. The request id is reused for a retry of the same question, so the server replays a committed turn. */
  async function ask(question: string, requestId: string, retries = 0): Promise<void> {
    if (!sessionId || phase === "listening" || phase === "goodbye" || phase === "closed") return;
    if (turnAbort.current) await stopTurn();
    const controller = new AbortController();
    turnAbort.current = controller;
    const seq = ++turnSeq.current;
    setIssue(null);
    setNote("");
    setPhase("thinking");
    setExchanges((prev) => {
      const next: Exchange = { requestId, asked: question, status: "waiting", code: null, lines: [], safety: "NONE", suggestions: [] };
      return prev.some((item) => item.requestId === requestId)
        ? prev.map((item) => (item.requestId === requestId ? { ...item, status: "waiting", code: null } : item))
        : [...prev, next];
    });
    let accepted = false;
    let code: string | null = null;
    let view: TalkAnswerView | null = null;
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId, text: question, locale }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        code = body?.error ?? "turn_failed";
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = "";
        for (;;) {
          const step = await reader.read();
          if (step.done) break;
          pending += decoder.decode(step.value, { stream: true });
          const parsed = parseSse(pending);
          pending = parsed.rest;
          for (const item of parsed.events) {
            if (item.event === "accepted") {
              accepted = true;
              setDraft((current) => (current.trim() === question ? "" : current));
              if (unsent.current?.requestId === requestId) unsent.current = null;
            } else if (item.event === "answer") {
              view = JSON.parse(item.data) as TalkAnswerView;
            } else if (item.event === "error") {
              code = (JSON.parse(item.data) as { code?: string }).code ?? "turn_failed";
            }
          }
        }
      }
    } catch {
      // A stop aborts the request. stopTurn has already marked the exchange, so nothing more happens here.
      if (controller.signal.aborted) return;
      code = accepted ? "turn_failed" : "network";
    } finally {
      if (turnAbort.current === controller) turnAbort.current = null;
    }
    if (seq !== turnSeq.current) return;

    const answered: TalkAnswerView | null = view;
    if (answered) {
      setExchanges((prev) =>
        prev.map((item) =>
          item.requestId === requestId
            ? { ...item, status: "answered", code: null, lines: answered.lines, safety: answered.safety, suggestions: answered.suggestions }
            : item,
        ),
      );
      setPhase("ready");
      return;
    }

    const failed = code ?? "turn_failed";
    setExchanges((prev) => prev.map((item) => (item.requestId === requestId ? { ...item, status: "failed", code: failed } : item)));
    if (failed === "request_conflict" && unsent.current?.requestId === requestId) unsent.current = null;
    if (failed === "turn_busy" && retries < 1) {
      // The previous turn is still releasing its lease after a stop. One short wait, then the same request.
      await new Promise((resolve) => window.setTimeout(resolve, 900));
      if (seq !== turnSeq.current) return;
      return ask(question, requestId, retries + 1);
    }
    if (TALK_TERMINAL_CODES.has(failed)) {
      setClosedCode(failed);
      setPhase("closed");
      return;
    }
    setIssue(failed);
    setPhase("ready");
  }

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const requestId = unsent.current?.text === text ? unsent.current.requestId : newId();
    unsent.current = { text, requestId };
    void ask(text, requestId);
  }

  function retryLast() {
    const failed = [...exchanges].reverse().find((item) => item.status === "failed");
    if (failed) void ask(failed.asked, failed.requestId);
  }

  function restart() {
    setSessionId(null);
    setAttempt((value) => value + 1);
  }

  function stopRecorder() {
    if (stopTimer.current) window.clearTimeout(stopTimer.current);
    stopTimer.current = null;
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function finishRecording(mime: string) {
    const blob = new Blob(chunks.current, { type: mime || "audio/webm" });
    chunks.current = [];
    setPhase((current) => (current === "listening" ? "ready" : current));
    if (discardAudio.current) return;
    if (!sessionId || blob.size < 1) {
      setNote(copy.missed);
      return;
    }
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/transcribe?locale=${locale}`, {
        method: "POST",
        headers: { "content-type": blob.type || "audio/webm" },
        body: blob,
      });
      const body = (await response.json().catch(() => null)) as { text?: string } | null;
      if (!response.ok || !body?.text) {
        setNote(copy.missed);
        return;
      }
      setDraft(body.text);
      setNote(copy.checkWords);
    } catch {
      setNote(copy.missed);
    }
  }

  async function startListen() {
    if (!sessionId || phase === "thinking" || phase === "listening" || phase === "goodbye" || phase === "closed") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNote(copy.micBlocked);
      return;
    }
    holding.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!holding.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const rec = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      chunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      rec.onstop = () => {
        void finishRecording(rec.mimeType);
      };
      rec.start();
      recorder.current = rec;
      setPhase("listening");
      setNote("");
      stopTimer.current = window.setTimeout(() => stopRecorder(), 60_000);
    } catch {
      setNote(copy.micBlocked);
    }
  }

  async function openSource(source: TalkSource) {
    if (!sessionId) return;
    const seq = ++sheetSeq.current;
    setSheet(null);
    setSheetNote(copy.sheetLoading);
    if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
    try {
      const params = new URLSearchParams({ locale, start: String(source.charStart), end: String(source.charEnd) });
      const response = await fetch(`/api/v1/talk/${sessionId}/sources/${source.unitId}?${params.toString()}`);
      if (seq !== sheetSeq.current) return;
      if (!response.ok) {
        setSheetNote(response.status === 404 || response.status === 403 ? copy.storyHidden : copy.sheetError);
        return;
      }
      const body = (await response.json()) as TalkSourceDetail;
      if (seq !== sheetSeq.current) return;
      setSheet(body);
      setSheetNote("");
    } catch {
      if (seq === sheetSeq.current) setSheetNote(copy.sheetError);
    }
  }

  async function goodbye() {
    if (!sessionId || phase === "goodbye" || phase === "closed") return;
    await stopTurn();
    stopRecorder();
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/goodbye`, { method: "POST" });
      if (!response.ok) throw new Error("goodbye_failed");
      setIssue(null);
      setDraft("");
      unsent.current = null;
      setPhase("goodbye");
      setNote(copy.goodbyeDone);
    } catch {
      setNote(copy.goodbyeNotConfirmed);
    }
  }

  const lastAnswered = [...exchanges].reverse().find((item) => item.status === "answered");
  const lastFailed = [...exchanges].reverse().find((item) => item.status === "failed");
  const canRetry = Boolean(issue) && lastFailed != null && !["session_unavailable", "rate_limited", "turn_cancelled", "request_conflict"].includes(issue ?? "");

  const display =
    phase === "closed" && closedCode
      ? (copy.errors[closedCode] ?? copy.paused)
      : phase === "opening"
        ? copy.opening
        : phase === "open-failed"
          ? copy.openFailed
          : phase === "thinking"
            ? copy.thinking
            : phase === "listening"
              ? copy.listening
              : issue
                ? (copy.errors[issue] ?? copy.paused)
                : note;

  const ended = phase === "goodbye" || phase === "closed";

  return (
    <section className={styles.room} aria-labelledby={titleId}>
      <Monogram name={displayName} deceased={deceased} size="lg" />
      <h1 id={titleId} className={styles.name}>
        {displayName}
      </h1>
      <span className={styles.ai}>{copy.aiTextLabel}</span>
      <div className={styles.live} role="region" aria-label={copy.transcript}>
        {exchanges.map((item) => (
          <div className={styles.exchange} key={item.requestId}>
            <p className={styles.asked}>{item.asked}</p>
            {item.lines.map((line, index) => (
              <div className={styles.line} key={`${index}-${line.kind}`}>
                <p className={styles.words} data-quiet={isQuiet(line, item.safety) ? "true" : undefined}>
                  {line.text}
                </p>
                {line.caption ? <p className={styles.caption}>{line.caption}</p> : null}
                {line.sources.length > 0 ? (
                  <div className={styles.sources}>
                    {line.sources.map((source) => (
                      <button
                        key={`${source.unitId}:${source.charStart}:${source.charEnd}`}
                        type="button"
                        className={`${styles.source} ${styles.control}`}
                        onClick={() => void openSource(source)}
                      >
                        {copy.fromStories}
                        <span className={styles.srOnly}>{`, ${source.label}`}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {item.status === "answered" && item.safety === "CRISIS" ? (
              <section className={styles.crisis} role="alert">
                <p className={styles.crisisTitle}>{copy.crisisTitle}</p>
                <ul className={styles.crisisList}>
                  {copy.crisisLines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className={styles.crisisNote}>{copy.crisisNote}</p>
              </section>
            ) : null}
          </div>
        ))}
      </div>
      <p className={styles.status} role="status" aria-live="polite">
        {display}
      </p>
      {phase === "open-failed" ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={() => setAttempt((value) => value + 1)}>
          {copy.retry}
        </button>
      ) : null}
      {canRetry ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={retryLast}>
          {copy.retry}
        </button>
      ) : null}
      {issue === "session_unavailable" ? (
        <button type="button" className={`${styles.retry} ${styles.control}`} onClick={restart}>
          {copy.startAgain}
        </button>
      ) : null}
      {lastAnswered && lastAnswered.suggestions.length > 0 && !ended ? (
        <ul className={styles.chips} aria-label={copy.suggestions}>
          {lastAnswered.suggestions.map((item) => (
            <li key={item.unitId + item.text}>
              <button type="button" className={`${styles.chip} ${styles.control}`} onClick={() => void ask(item.text, newId())}>
                {item.text}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!ended && sessionId ? (
        <form className={styles.composer} onSubmit={submitDraft}>
          <label className={styles.srOnly} htmlFor={askId}>
            {copy.askLabel}
          </label>
          <textarea
            id={askId}
            className={styles.ask}
            value={draft}
            maxLength={500}
            rows={2}
            placeholder={copy.placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {phase === "thinking" ? (
            <button type="button" className={`${styles.stop} ${styles.control}`} onClick={() => void stopTurn()}>
              {copy.stop}
            </button>
          ) : (
            <button type="submit" className={`${styles.send} ${styles.control}`} disabled={!draft.trim()}>
              {copy.send}
            </button>
          )}
          <button
            type="button"
            className={`${styles.hold} ${styles.control}`}
            aria-pressed={phase === "listening"}
            onPointerDown={(event) => {
              holding.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              void startListen();
            }}
            onPointerUp={() => {
              holding.current = false;
              stopRecorder();
            }}
            onPointerCancel={() => {
              holding.current = false;
              stopRecorder();
            }}
            onKeyDown={(event) => {
              if (event.repeat) return;
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                holding.current = true;
                void startListen();
              }
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                holding.current = false;
                stopRecorder();
              }
            }}
            onBlur={() => {
              if (recorder.current?.state === "recording") {
                holding.current = false;
                stopRecorder();
              }
            }}
          >
            {phase === "listening" ? copy.listening : copy.hold}
          </button>
        </form>
      ) : null}
      {!ended && sessionId ? (
        <button type="button" className={`${styles.goodbye} ${styles.control}`} onClick={() => void goodbye()}>
          {copy.goodbye}
        </button>
      ) : null}
      {ended ? (
        <a ref={backRef} className={styles.back} href={`/app/m/${subjectId}`}>
          {copy.back}
        </a>
      ) : null}
      <dialog ref={dialogRef} className={styles.sheet} aria-labelledby="story-title" onClose={() => setSheet(null)}>
        <h2 id="story-title">{sheet?.label ?? copy.fromStories}</h2>
        {sheet?.date ? <p className={styles.date}>{sheet.date}</p> : null}
        <p className={styles.excerpt}>{sheet?.excerpt ?? sheetNote}</p>
        <button type="button" className={`${styles.close} ${styles.control}`} onClick={() => dialogRef.current?.close()}>
          {copy.close}
        </button>
      </dialog>
    </section>
  );
}
