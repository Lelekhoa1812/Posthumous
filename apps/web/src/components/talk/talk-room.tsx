"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { TalkAnswerView, TalkLine, TalkSourceDetail } from "@posthumous/contracts";
import { Monogram } from "@/components/app/monogram";
import { talkCopy, type TalkLocale } from "@/lib/i18n/talk";
import styles from "./talk.module.css";

type Phase = "opening" | "ready" | "listening" | "thinking" | "goodbye";

type Props = {
  subjectId: string;
  displayName: string;
  deceased: boolean;
  locale: TalkLocale;
};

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

export function TalkRoom({ subjectId, displayName, deceased, locale }: Props) {
  const copy = talkCopy(locale);
  const askId = useId();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const turnAbort = useRef<AbortController | null>(null);
  const holding = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stopTimer = useRef<number | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("opening");
  const [lines, setLines] = useState<TalkLine[]>([]);
  const [suggestions, setSuggestions] = useState<TalkAnswerView["suggestions"]>([]);
  const [asked, setAsked] = useState("");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState(copy.opening);
  const [sheet, setSheet] = useState<TalkSourceDetail | null>(null);
  const [sheetNote, setSheetNote] = useState("");

  useEffect(() => {
    let gone = false;
    void (async () => {
      const response = await fetch(`/api/v1/memorials/${subjectId}/talk`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      const body = (await response.json().catch(() => null)) as { sessionId?: string; error?: string } | null;
      if (gone) return;
      if (!response.ok || !body?.sessionId) {
        setPhase("ready");
        setNote(copy.paused);
        return;
      }
      setSessionId(body.sessionId);
      setPhase("ready");
      setNote("");
    })();
    return () => {
      gone = true;
    };
  }, [subjectId, locale, copy.paused]);

  useEffect(() => {
    return () => {
      turnAbort.current?.abort();
      recorder.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
    };
  }, []);

  async function cancelTurn() {
    turnAbort.current?.abort();
    turnAbort.current = null;
    if (sessionId) {
      await fetch(`/api/v1/talk/${sessionId}/cancel`, { method: "POST" }).catch(() => undefined);
    }
    setPhase("ready");
  }

  async function ask(text: string) {
    const question = text.trim();
    if (!sessionId || !question || phase === "listening" || phase === "goodbye") return;
    if (phase === "thinking") await cancelTurn();
    const controller = new AbortController();
    turnAbort.current = controller;
    setAsked(question);
    setPhase("thinking");
    setNote(copy.thinking);
    setSuggestions([]);
    try {
      const response = await fetch(`/api/v1/talk/${sessionId}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), text: question, locale }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        setNote(copy.paused);
        setPhase("ready");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      let sawAnswer = false;
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        pending += decoder.decode(step.value, { stream: true });
        const parsed = parseSse(pending);
        pending = parsed.rest;
        for (const item of parsed.events) {
          if (item.event === "answer") {
            const view = JSON.parse(item.data) as TalkAnswerView;
            setLines(view.lines);
            setSuggestions(view.suggestions);
            setNote("");
            sawAnswer = true;
          }
          if (item.event === "error") setNote(copy.paused);
        }
      }
      if (!sawAnswer && !controller.signal.aborted) setNote(copy.paused);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setNote(copy.paused);
    } finally {
      if (turnAbort.current === controller) {
        turnAbort.current = null;
        setPhase("ready");
      }
    }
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
    setPhase("ready");
    if (!sessionId || blob.size < 1) {
      setNote(copy.missed);
      return;
    }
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
  }

  async function startListen() {
    if (!sessionId || phase === "thinking" || phase === "listening" || phase === "goodbye") return;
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
      setNote(copy.listening);
      stopTimer.current = window.setTimeout(() => stopRecorder(), 60_000);
    } catch {
      setNote(copy.micBlocked);
    }
  }

  async function openSource(unitId: string) {
    if (!sessionId) return;
    setSheet(null);
    setSheetNote(copy.sheetLoading);
    if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
    const response = await fetch(`/api/v1/talk/${sessionId}/sources/${unitId}?locale=${locale}`);
    if (!response.ok) {
      setSheetNote(copy.storyHidden);
      return;
    }
    const body = (await response.json()) as TalkSourceDetail;
    setSheet(body);
    setSheetNote("");
  }

  async function goodbye() {
    if (!sessionId || phase === "goodbye") return;
    await cancelTurn();
    stopRecorder();
    await fetch(`/api/v1/talk/${sessionId}/goodbye`, { method: "POST" }).catch(() => undefined);
    setPhase("goodbye");
    setDraft("");
    setSuggestions([]);
    setNote(copy.goodbyeDone);
  }

  const quiet = (line: TalkLine) => line.kind === "UNKNOWN" || line.kind === "SYSTEM" || line.voice === "TEXT_ONLY";

  return (
    <section className={styles.room} aria-labelledby={titleId}>
      <Monogram name={displayName} deceased={deceased} size="lg" />
      <h1 id={titleId} className={styles.name}>
        {displayName}
      </h1>
      <span className={styles.ai}>{copy.aiLabel}</span>
      <div className={styles.live} aria-live="polite">
        {asked ? <p className={styles.asked}>{asked}</p> : null}
        {lines.map((line, index) => (
          <div className={styles.line} key={`${index}-${line.kind}`}>
            <p className={styles.words} data-quiet={quiet(line) ? "true" : undefined}>
              {line.text}
            </p>
            {line.caption ? <p className={styles.caption}>{line.caption}</p> : null}
            {line.sources.length > 0 ? (
              <div className={styles.sources}>
                {line.sources.map((source) => (
                  <button
                    key={source.unitId}
                    type="button"
                    className={`${styles.source} ${styles.control}`}
                    onClick={() => void openSource(source.unitId)}
                  >
                    {copy.fromStories}
                    <span className={styles.srOnly}>{`, ${source.label}`}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {note ? <p className={styles.status}>{note}</p> : null}
      </div>
      {suggestions.length > 0 && phase !== "goodbye" ? (
        <ul className={styles.chips} aria-label={copy.suggestions}>
          {suggestions.map((item) => (
            <li key={item.unitId + item.text}>
              <button type="button" className={`${styles.chip} ${styles.control}`} onClick={() => void ask(item.text)}>
                {item.text}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {phase !== "goodbye" && sessionId ? (
        <form
          className={styles.composer}
          onSubmit={(event) => {
            event.preventDefault();
            const next = draft;
            setDraft("");
            void ask(next);
          }}
        >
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
            <button type="button" className={`${styles.stop} ${styles.control}`} onClick={() => void cancelTurn()}>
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
      {phase !== "goodbye" && sessionId ? (
        <button type="button" className={`${styles.goodbye} ${styles.control}`} onClick={() => void goodbye()}>
          {copy.goodbye}
        </button>
      ) : phase === "goodbye" ? (
        <a className={styles.back} href={`/app/m/${subjectId}`}>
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
