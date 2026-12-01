"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { LanternSceneHandle } from "./lantern-scene";

const LanternScene = dynamic(() => import("./lantern-scene").then((m) => m.LanternScene), { ssr: false });

function canRender(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

type BackdropCopy = {
  label: string;
  placeholder: string;
  action: string;
  hint: string;
  sent: string;
};

/**
 * The hero's living backdrop. The poster paints first (it is the LCP image); the scene fades in over it
 * once its first frame is drawn. Reduced motion, no WebGL or a lost context keeps the poster.
 */
export function LanternBackdrop({ copy }: { copy: BackdropCopy }) {
  const scene = useRef<LanternSceneHandle>(null);
  const [mode, setMode] = useState<"poster" | "loading" | "live">("poster");
  const [name, setName] = useState("");
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    if (!canRender()) return;
    const start = () => setMode((m) => (m === "poster" ? "loading" : m));
    const timer = setTimeout(start, 350);
    return () => clearTimeout(timer);
  }, []);

  function release(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    scene.current?.release(n);
    setSent(n);
    setName("");
  }

  return (
    <>
      <div className="hero-backdrop" data-mode={mode} aria-hidden>
        <div className="hero-poster" />
        {mode !== "poster" ? (
          <LanternScene ref={scene} onReady={() => setMode("live")} onLost={() => setMode("poster")} />
        ) : null}
        <div className="hero-veil" />
      </div>
      {mode === "live" ? (
          <form className="lantern-form" onSubmit={release}>
            <label htmlFor="lantern-name">{copy.label}</label>
            <div className="lantern-row">
              <input
                id="lantern-name"
                value={name}
                maxLength={40}
                autoComplete="off"
                placeholder={copy.placeholder}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" disabled={!name.trim()}>
                {copy.action}
              </button>
            </div>
            <p className="lantern-hint" aria-live="polite">
              {sent ? copy.sent.replace("{name}", sent) : copy.hint}
            </p>
          </form>
      ) : null}
    </>
  );
}
