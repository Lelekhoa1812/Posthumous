#!/usr/bin/env node
/**
 * Automated production & staging smoke verification for Posthumous (Wave 9A).
 *
 * Zero external dependencies beyond Node 22 built-in `fetch`, with an optional `--vercel-curl`
 * mode backed by `npx -y vercel@latest curl` when Vercel Deployment Protection is enabled.
 *
 * Usage:
 *   node scripts/ops/smoke.mjs --base https://your-host.example
 *   node scripts/ops/smoke.mjs --vercel-curl --deployment https://<deployment>.vercel.app
 *   pnpm smoke -- --base http://localhost:3000
 */

import { spawnSync } from "node:child_process";

const READY_CHECKS = ["postgres", "redis", "s3", "mongo", "config"];

function usage() {
  console.log(`Usage:
  node scripts/ops/smoke.mjs --base <url> [--timeout <ms>]
  node scripts/ops/smoke.mjs --vercel-curl [--deployment <url-or-id>] [--protection-bypass <secret>] [--timeout <ms>]

Options:
  --base <url>                 Base URL for direct Node fetch mode (or set SMOKE_BASE_URL)
  --vercel-curl                Use \`npx -y vercel@latest curl\` for Deployment Protection bypass
  --deployment <url-or-id>     Target deployment URL or ID for --vercel-curl mode
  --protection-bypass <secret> Optional Vercel protection bypass secret (never printed)
  --timeout <ms>               Per-request timeout in milliseconds (default: 15000)
  -h, --help                   Show this help text`);
}

function parseArgs(argv) {
  const opts = {
    base: process.env.SMOKE_BASE_URL ?? "",
    vercelCurl: false,
    deployment: "",
    protectionBypass: process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? "",
    timeoutMs: 15_000,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--vercel-curl") {
      opts.vercelCurl = true;
    } else if (arg === "--base" && argv[i + 1]) {
      opts.base = argv[++i];
    } else if (arg === "--deployment" && argv[i + 1]) {
      opts.deployment = argv[++i];
    } else if (arg === "--protection-bypass" && argv[i + 1]) {
      opts.protectionBypass = argv[++i];
    } else if (arg === "--timeout" && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (!Number.isFinite(parsed) || parsed < 1000) {
        throw new Error("--timeout must be a number >= 1000");
      }
      opts.timeoutMs = Math.floor(parsed);
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

/**
 * Parses raw `curl -i` stdout (potentially prefixed by 1xx responses or CLI lines)
 * into `{ status, headers, body }`.
 */
function parseCurlResponse(raw) {
  const httpStart = raw.search(/HTTP\/\d(?:\.\d)?\s+\d{3}/);
  if (httpStart < 0) {
    throw new Error("no HTTP response found in vercel curl output");
  }
  let remainder = raw.slice(httpStart);

  while (true) {
    const sepMatch = remainder.match(/\r?\n\r?\n/);
    const headerBlock = sepMatch ? remainder.slice(0, sepMatch.index) : remainder;
    const afterHeaders = sepMatch ? remainder.slice(sepMatch.index + sepMatch[0].length) : "";
    const lines = headerBlock.split(/\r?\n/);
    const statusLine = lines[0] ?? "";
    const statusMatch = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/);
    if (!statusMatch) {
      throw new Error(`unexpected HTTP status line: ${statusLine.slice(0, 60)}`);
    }
    const status = Number(statusMatch[1]);
    // Skip interim 1xx responses (e.g. 100 Continue) if followed by another HTTP block.
    if (status >= 100 && status < 200 && /^HTTP\/\d/.test(afterHeaders)) {
      remainder = afterHeaders;
      continue;
    }
    const headers = new Headers();
    for (let i = 1; i < lines.length; i += 1) {
      const idx = lines[i].indexOf(":");
      if (idx > 0) {
        const name = lines[i].slice(0, idx).trim();
        const value = lines[i].slice(idx + 1).trim();
        headers.append(name, value);
      }
    }
    return { status, headers, body: afterHeaders };
  }
}

async function requestWithFetch(base, path, timeoutMs) {
  const url = new URL(path, base.endsWith("/") ? base : `${base}/`).toString();
  const started = Date.now();
  const response = await fetch(url, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body,
    ms: Date.now() - started,
  };
}

function requestWithVercelCurl(opts, path) {
  const timeoutSec = Math.max(1, Math.ceil(opts.timeoutMs / 1000));
  const args = ["-y", "vercel@latest", "curl", path];
  const deployment = opts.deployment || opts.base;
  if (deployment) args.push("--deployment", deployment);
  if (opts.protectionBypass) args.push("--protection-bypass", opts.protectionBypass);
  args.push("--", "-sS", "-i", "--max-time", String(timeoutSec));

  const started = Date.now();
  const result = spawnSync("npx", args, {
    encoding: "utf8",
    timeout: opts.timeoutMs + 20_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  const ms = Date.now() - started;

  if (result.error) {
    throw new Error(`vercel curl failed to launch: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const errLine = (result.stderr || result.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-2)
      .join(" | ");
    throw new Error(`vercel curl exited ${result.status}${errLine ? `: ${errLine}` : ""}`);
  }

  const parsed = parseCurlResponse(result.stdout || "");
  return { ...parsed, ms };
}

function safeJson(body) {
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch {
    return { ok: false, value: null };
  }
}

function hasHtmlLang(html, expectedLang) {
  const escaped = expectedLang.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`<html\\b[^>]*\\blang=["']${escaped}["']`, "i").test(html);
}

function locationTargetsSignIn(location) {
  if (!location) return false;
  if (location.startsWith("/auth/sign-in")) return true;
  try {
    const parsed = new URL(location, "https://smoke.local");
    return parsed.pathname === "/auth/sign-in" || parsed.pathname.startsWith("/auth/sign-in/");
  } catch {
    return false;
  }
}

const CHECKS = [
  {
    name: "Health",
    path: "/api/health",
    verify(res) {
      if (res.status !== 200) return { ok: false, detail: `expected 200, got ${res.status}` };
      const parsed = safeJson(res.body);
      if (!parsed.ok || parsed.value?.status !== "ok") {
        return { ok: false, detail: `expected {"status":"ok"}` };
      }
      return { ok: true, detail: `status=ok` };
    },
  },
  {
    name: "Readiness",
    path: "/api/ready",
    verify(res) {
      const parsed = safeJson(res.body);
      if (res.status !== 200) {
        const failed = parsed.ok && parsed.value?.checks
          ? READY_CHECKS.filter((k) => parsed.value.checks?.[k]?.ok !== true)
          : [];
        const suffix = failed.length > 0 ? ` (failed: ${failed.join(", ")})` : "";
        return { ok: false, detail: `expected 200, got ${res.status}${suffix}` };
      }
      if (!parsed.ok || parsed.value?.status !== "ok" || typeof parsed.value?.checks !== "object") {
        return { ok: false, detail: `malformed readiness payload` };
      }
      const failed = READY_CHECKS.filter((k) => parsed.value.checks?.[k]?.ok !== true);
      if (failed.length > 0) {
        return { ok: false, detail: `checks not ok: ${failed.join(", ")}` };
      }
      return { ok: true, detail: `5/5 stores ok (${READY_CHECKS.join(",")})` };
    },
  },
  {
    name: "Landing (en-AU)",
    path: "/",
    verify(res) {
      if (res.status !== 200) return { ok: false, detail: `expected 200, got ${res.status}` };
      if (!hasHtmlLang(res.body, "en-AU")) {
        return { ok: false, detail: `missing <html lang="en-AU">` };
      }
      return { ok: true, detail: `lang="en-AU"` };
    },
  },
  {
    name: "Landing (vi)",
    path: "/vi",
    verify(res) {
      if (res.status !== 200) return { ok: false, detail: `expected 200, got ${res.status}` };
      if (!hasHtmlLang(res.body, "vi")) {
        return { ok: false, detail: `missing <html lang="vi">` };
      }
      return { ok: true, detail: `lang="vi"` };
    },
  },
  {
    name: "Auth sign-in",
    path: "/auth/sign-in",
    verify(res) {
      if (res.status !== 200) return { ok: false, detail: `expected 200, got ${res.status}` };
      return { ok: true, detail: `rendered` };
    },
  },
  {
    name: "Auth sign-up",
    path: "/auth/sign-up",
    verify(res) {
      if (res.status !== 200) return { ok: false, detail: `expected 200, got ${res.status}` };
      return { ok: true, detail: `rendered` };
    },
  },
  {
    name: "App auth gate",
    path: "/app",
    verify(res) {
      const location = res.headers.get("location") ?? "";
      if (res.status !== 307) {
        return { ok: false, detail: `expected 307, got ${res.status}` };
      }
      if (!locationTargetsSignIn(location)) {
        return { ok: false, detail: `unexpected redirect location: ${location || "(empty)"}` };
      }
      return { ok: true, detail: `307 -> ${location}` };
    },
  },
  {
    name: "API auth gate",
    path: "/api/v1/memorials",
    verify(res) {
      const cacheControl = res.headers.get("cache-control") ?? "";
      if (res.status !== 401) {
        return { ok: false, detail: `expected 401, got ${res.status}` };
      }
      if (!cacheControl.toLowerCase().includes("no-store")) {
        return { ok: false, detail: `expected cache-control: no-store, got "${cacheControl || "(none)"}"` };
      }
      return { ok: true, detail: `401, cache-control: ${cacheControl}` };
    },
  },
];

function pad(str, width) {
  return String(str).padEnd(width, " ");
}

function printTable(results, targetLabel, mode) {
  console.log(`\nPosthumous Smoke Verification (${mode})`);
  console.log(`Target: ${targetLabel}\n`);

  const cols = {
    result: 6,
    name: Math.max(14, ...results.map((r) => r.name.length)),
    path: Math.max(18, ...results.map((r) => r.path.length)),
    status: 6,
    ms: 8,
  };

  const header = `${pad("RESULT", cols.result)}  ${pad("CHECK", cols.name)}  ${pad("PATH", cols.path)}  ${pad("HTTP", cols.status)}  ${pad("TIME", cols.ms)}  DETAIL`;
  console.log(header);
  console.log("-".repeat(header.length + 18));

  for (const r of results) {
    const badge = r.ok ? "PASS" : "FAIL";
    const status = r.status == null ? "ERR" : String(r.status);
    const time = r.ms == null ? "-" : `${r.ms}ms`;
    console.log(
      `${pad(badge, cols.result)}  ${pad(r.name, cols.name)}  ${pad(r.path, cols.path)}  ${pad(status, cols.status)}  ${pad(time, cols.ms)}  ${r.detail}`,
    );
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\nSummary: ${passed}/${results.length} checks passed`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    process.exit(0);
  }

  if (!opts.vercelCurl && !opts.base) {
    console.error("Error: provide --base <url> (or SMOKE_BASE_URL), or pass --vercel-curl [--deployment <url>].");
    usage();
    process.exit(2);
  }

  const mode = opts.vercelCurl ? "vercel-curl" : "fetch";
  const targetLabel = opts.vercelCurl
    ? (opts.deployment || opts.base || "(linked Vercel project)")
    : opts.base;

  const runCheck = async (check) => {
    try {
      const res = opts.vercelCurl
        ? requestWithVercelCurl(opts, check.path)
        : await requestWithFetch(opts.base, check.path, opts.timeoutMs);
      const verdict = check.verify(res);
      return {
        name: check.name,
        path: check.path,
        status: res.status,
        ms: res.ms,
        ok: verdict.ok,
        detail: verdict.detail,
      };
    } catch (err) {
      return {
        name: check.name,
        path: check.path,
        status: null,
        ms: null,
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  };

  let results;
  if (opts.vercelCurl) {
    // Run sequentially under npx to avoid npm cache lock contention.
    results = [];
    for (const check of CHECKS) {
      results.push(await runCheck(check));
    }
  } else {
    results = await Promise.all(CHECKS.map((check) => runCheck(check)));
  }

  printTable(results, targetLabel, mode);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

main().catch((err) => {
  console.error(`Smoke script error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
