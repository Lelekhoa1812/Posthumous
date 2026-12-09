#!/usr/bin/env node
// Full-page screenshots of every route at four widths, plus console errors, for UI audit rounds.
// Usage: node scripts/ui/capture.mjs <round> [--base http://localhost:3000] [--only landing,voice]
// Run the app with scripts/ui/dev-test.mjs first so the audit accounts live on the Neon test branch.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, request } from "playwright";

const args = process.argv.slice(2);
const round = args[0] && !args[0].startsWith("--") ? args[0] : `r${Date.now()}`;
const base = args.includes("--base") ? args[args.indexOf("--base") + 1] : "http://localhost:3000";
const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1].split(",")) : null;
const out = new URL(`../../.ui-shots/${round}/`, import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const PASSWORD = process.env.UI_AUDIT_PASSWORD ?? "AuditShot1!Aa";
const VIEWPORTS = [
  { w: 1440, h: 900 },
  { w: 1024, h: 768 },
  { w: 768, h: 1024 },
  { w: 390, h: 844, mobile: true },
];

async function session(email, name) {
  const ctx = await request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base } });
  let res = await ctx.post("/api/auth/sign-in/email", { data: { email, password: PASSWORD } });
  if (!res.ok()) res = await ctx.post("/api/auth/sign-up/email", { data: { email, password: PASSWORD, name } });
  if (!res.ok()) throw new Error(`auth failed for ${email}: ${res.status()}`);
  return ctx;
}

async function ensureMemorial(ctx) {
  const list = await (await ctx.get("/api/v1/memorials")).json();
  const found = list.items?.find((m) => m.displayName === "Nguyễn Thị Lan");
  if (found) return found.subjectId;
  const created = await ctx.post("/api/v1/memorials", {
    data: { displayName: "Nguyễn Thị Lan", locale: "vi", kind: "deceased", deathConfirmed: true, adultConfirmed: true },
  });
  if (!created.ok()) throw new Error(`create memorial failed: ${created.status()} ${await created.text()}`);
  const { subjectId } = await created.json();
  const opened = await ctx.post(`/api/v1/memorials/${subjectId}/open`, {
    data: { termsVersion: "posthumous-terms-2026-12", includeVoice: true },
  });
  if (!opened.ok()) throw new Error(`open memorial failed: ${opened.status()} ${await opened.text()}`);
  return subjectId;
}

const full = await session("ui-audit-full@example.test", "Minh Tran");
const empty = await session("ui-audit-empty@example.test", "Ava Nguyen");
const subjectId = await ensureMemorial(full);

const pages = [
  { key: "landing", path: "/", state: null },
  { key: "sign-in", path: "/auth/sign-in", state: null },
  { key: "sign-up", path: "/auth/sign-up", state: null },
  { key: "home-empty", path: "/app", state: empty },
  { key: "home", path: "/app", state: full },
  { key: "new", path: "/app/new", state: full },
  { key: "overview", path: `/app/m/${subjectId}`, state: full },
  { key: "voice", path: `/app/m/${subjectId}/voice`, state: full },
  { key: "talk", path: `/app/m/${subjectId}/talk`, state: full },
  { key: "stories", path: `/app/m/${subjectId}/stories`, state: full },
  { key: "stories-new", path: `/app/m/${subjectId}/stories/new`, state: full },
  { key: "stories-review", path: `/app/m/${subjectId}/stories/review`, state: full },
  { key: "stories-publish", path: `/app/m/${subjectId}/stories/publish`, state: full },
  { key: "people", path: `/app/m/${subjectId}/people`, state: full },
  { key: "disclosure", path: `/app/m/${subjectId}/people/disclosure`, state: full },
  { key: "exports", path: `/app/m/${subjectId}/exports`, state: full },
  { key: "security", path: "/app/security", state: full },
  { key: "privacy", path: "/privacy", state: null },
  { key: "terms", path: "/terms", state: null },
  { key: "invite", path: "/invite/not-a-real-token", state: null },
  { key: "vi-landing", path: "/vi", state: null },
  { key: "vi-privacy", path: "/vi/privacy", state: null },
].filter((p) => !only || only.has(p.key));

const states = new Map();
for (const p of pages) if (p.state && !states.has(p.state)) states.set(p.state, await p.state.storageState());

const browser = await chromium.launch();
const report = [];
for (const vp of VIEWPORTS) {
  for (const p of pages) {
    const context = await browser.newContext({
      viewport: { width: vp.w, height: vp.h },
      deviceScaleFactor: vp.mobile ? 2 : 1,
      isMobile: !!vp.mobile,
      hasTouch: !!vp.mobile,
      storageState: p.state ? states.get(p.state) : undefined,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`));
    const res = await page.goto(base + p.path, { waitUntil: "networkidle", timeout: 90_000 }).catch((e) => ({ status: () => `ERR ${e.message}` }));
    await page.waitForTimeout(p.key === "landing" ? 2500 : 700);
    const file = `${p.key}@${vp.w}.png`;
    await page.screenshot({ path: out + file, fullPage: true });
    report.push({ page: p.key, width: vp.w, status: res?.status?.(), url: page.url().replace(base, ""), errors });
    await context.close();
  }
}
await browser.close();
writeFileSync(out + "report.json", JSON.stringify({ round, base, subjectId, report }, null, 2));
console.log(`saved ${report.length} shots to .ui-shots/${round}/`);
for (const r of report) if (r.errors.length || (r.status && r.status !== 200)) console.log(r.page, r.width, r.status, r.url, r.errors.slice(0, 2));
