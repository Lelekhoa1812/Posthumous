/**
 * Hardware echo through Chrome's own echo cancellation (C-G5). Plays a clip out of a chosen speaker from a page while the
 * same page records the built-in microphone with the talk room's exact constraints (echoCancellation, autoGainControl),
 * then saves a mono 16 kHz WAV for scripts/probes/echo-recording.ts. AUDIBLE: it plays through the speakers.
 *
 *   node scripts/ui/echo-aec-hardware.mjs <clip.wav> <out.wav> [speakerLabelSubstring]
 */
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { chromium } from "playwright";

const [clip, out, speaker = "MacBook Pro Speakers"] = process.argv.slice(2);
if (!clip || !out) throw new Error("usage: echo-aec-hardware.mjs <clip.wav> <out.wav> [speaker]");
const wav = readFileSync(clip);
let captured = null;
const page = `<!doctype html><meta charset=utf-8><body><script>
window.run = async (speakerLabel) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const devs = await navigator.mediaDevices.enumerateDevices();
  const sink = devs.find((d) => d.kind === "audiooutput" && d.label.includes(speakerLabel));
  const audio = new Audio("/clip.wav");
  if (sink && audio.setSinkId) await audio.setSinkId(sink.deviceId);
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  src.connect(proc); proc.connect(ctx.destination);
  await new Promise((r) => setTimeout(r, 1500));
  await audio.play();
  await new Promise((r) => setTimeout(r, 9500));
  const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  const ratio = ctx.sampleRate / 16000, m = Math.floor(n / ratio), pcm = new Int16Array(m);
  for (let i = 0; i < m; i++) pcm[i] = Math.max(-1, Math.min(1, all[Math.floor(i * ratio)])) * 32767;
  await fetch("/rec", { method: "POST", body: pcm.buffer });
  return { sinkFound: !!sink, sinkLabel: sink?.label ?? null, rate: ctx.sampleRate, settings: stream.getAudioTracks()[0].getSettings() };
};
</script>`;
const server = http.createServer((req, res) => {
  if (req.url === "/clip.wav") { res.setHeader("content-type", "audio/wav"); res.end(wav); return; }
  if (req.url === "/rec" && req.method === "POST") {
    const parts = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => { captured = Buffer.concat(parts); res.end("ok"); });
    return;
  }
  res.setHeader("content-type", "text/html"); res.end(page);
});
await new Promise((r) => server.listen(4599, r));
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream"] });
const ctx = await browser.newContext({ permissions: ["microphone"] });
const p = await ctx.newPage();
await p.goto("http://localhost:4599/");
const info = await p.evaluate((s) => window.run(s), speaker);
await browser.close();
server.close();
const header = Buffer.alloc(44);
header.write("RIFF", 0); header.writeUInt32LE(36 + captured.length, 4); header.write("WAVEfmt ", 8);
header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(16000, 24);
header.writeUInt32LE(32000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(captured.length, 40);
writeFileSync(out, Buffer.concat([header, captured]));
console.log(JSON.stringify(info), "bytes", captured.length);
