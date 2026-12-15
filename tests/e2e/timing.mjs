// Transcript timing against ground truth. Captions are timed from the transcript, so its word
// times must be right. This speaks a known script one word at a time (FFmpeg's built-in voice),
// joined with gaps of known length, so every word's true start and end is exact. It then runs
// the clip through ingest, normalise and transcribe, and compares.
//   node tests/e2e/timing.mjs [--voice slt] [--noise]
// Pass: at least 90% of words recognised, start times within 0.10 s at the median and 0.20 s
// at the 90th percentile (captions lead each word by 0.06 s; under 0.1 s reads as in sync).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { probe } from "../../scripts/lib/media.mjs";
import { readJson, run, runBuffer } from "../../scripts/lib/util.mjs";

const { values: opt } = parseArgs({ options: { voice: { type: "string", default: "slt" }, noise: { type: "boolean", default: false }, keep: { type: "boolean", default: false } } });

// A script with the things talking heads do: short and long words, numbers spoken as words,
// quick runs, and pauses of different lengths (seconds after each word; default between words).
const SCRIPT = [
  ["here", "is", "the", "one", "thing", "nobody", "tells", "you", "about", "starting", 0.7],
  ["most", "people", "think", "you", "need", "expensive", "equipment", "to", "make", "great", "videos", 0.5],
  ["but", "honestly", "your", "phone", "is", "more", "than", "enough", 1.1],
  ["what", "matters", "is", "the", "light", "and", "the", "sound", 0.4],
  ["so", "find", "a", "window", "turn", "off", "the", "fan", "and", "just", "start", "talking", 0.9],
  ["remember", "nobody", "watches", "the", "first", "seconds", "twice", 0.6],
];
const GAP = 0.09; // between words inside a phrase
const RATE = 16000;

const work = mkdtempSync(join(tmpdir(), "rs-timing-"));
const trim = "silenceremove=start_periods=1:start_threshold=-50dB";

/** One word as 16 kHz mono s16 PCM, silence trimmed from both ends. */
async function speak(word) {
  return runBuffer("ffmpeg", ["-hide_banner", "-nostdin", "-v", "error", "-f", "lavfi", "-i", `flite=text='${word}':voice=${opt.voice}`, "-af", `aresample=${RATE},${trim},areverse,${trim},areverse`, "-ac", "1", "-f", "s16le", "-"]);
}

const silence = (s) => Buffer.alloc(Math.round(s * RATE) * 2);
const parts = [silence(0.8)];
const truth = [];
let t = 0.8;
for (const phrase of SCRIPT) {
  const pause = typeof phrase.at(-1) === "number" ? phrase.at(-1) : 0.5;
  const words = phrase.filter((w) => typeof w === "string");
  for (const [i, w] of words.entries()) {
    const pcm = await speak(w);
    const dur = pcm.length / 2 / RATE;
    truth.push({ text: w, start: +t.toFixed(3), end: +(t + dur).toFixed(3) });
    parts.push(pcm);
    t += dur;
    const gap = i === words.length - 1 ? pause : GAP;
    parts.push(silence(gap));
    t += gap;
  }
}
parts.push(silence(1.0));
t += 1.0;
const raw = join(work, "speech.raw");
writeFileSync(raw, Buffer.concat(parts));

// A phone-shaped clip: portrait picture, AAC audio, optional room noise under the voice.
const clip = join(work, "timing-check.mp4");
const audioIn = ["-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", raw];
const noise = opt.noise ? ["-f", "lavfi", "-i", `anoisesrc=color=pink:amplitude=0.02:sample_rate=${RATE}:duration=${t.toFixed(2)}`] : [];
const mix = opt.noise ? ["-filter_complex", "[1:a][2:a]amix=inputs=2:duration=first:normalize=0[a]", "-map", "0:v", "-map", "[a]"] : ["-map", "0:v", "-map", "1:a"];
await run("ffmpeg", ["-hide_banner", "-nostdin", "-y", "-f", "lavfi", "-i", `color=c=0x6b5e52:size=720x1280:rate=30:duration=${t.toFixed(2)}`, ...audioIn, ...noise, ...mix, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-shortest", clip]);

process.env.REEL_STUDIO_HOME = join(work, "ws");
const { initWorkspace } = await import("../../scripts/lib/project.mjs");
const { ingest } = await import("../../scripts/stages/ingest.mjs");
const { normalise } = await import("../../scripts/stages/normalise.mjs");
const { transcribe } = await import("../../scripts/stages/transcribe.mjs");
initWorkspace();
const t0 = Date.now();
const { project } = await ingest(clip, { name: "timing" });
await normalise(project);
const tr = await transcribe(project);
const heard = readJson(join(project, "transcript.json")).words;

// Align heard words to the script (longest common subsequence on normalised text).
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9']/g, "");
const a = truth.map((w) => norm(w.text));
const b = heard.map((w) => norm(w.text));
const L = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
const pairs = [];
for (let i = 0, j = 0; i < a.length && j < b.length; ) {
  if (a[i] === b[j]) pairs.push([truth[i++], heard[j++]]);
  else if (L[i + 1][j] >= L[i][j + 1]) i++;
  else j++;
}
const errs = (f) => pairs.map(([x, y]) => Math.abs(f(y) - f(x))).sort((p, q) => p - q);
const pct = (arr, p) => (arr.length ? +arr[Math.min(arr.length - 1, Math.floor(arr.length * p))].toFixed(3) : null);
const starts = errs((w) => w.start);
const ends = errs((w) => w.end);
const signed = pairs.map(([x, y]) => y.start - x.start);
const result = {
  voice: opt.voice,
  noise: opt.noise,
  engine: tr.engine,
  clip_s: +(await probe(clip)).duration.toFixed(2),
  seconds: Math.round((Date.now() - t0) / 100) / 10,
  words: truth.length,
  heard: heard.length,
  matched: pairs.length,
  recall: +(pairs.length / truth.length).toFixed(3),
  start_error_s: { median: pct(starts, 0.5), p90: pct(starts, 0.9), max: pct(starts, 1) },
  end_error_s: { median: pct(ends, 0.5), p90: pct(ends, 0.9), max: pct(ends, 1) },
  start_bias_s: +(signed.reduce((s, x) => s + x, 0) / Math.max(1, signed.length)).toFixed(3),
  worst_ends: pairs.map(([x, y]) => ({ word: x.text, true_end: x.end, heard_end: y.end, off: +(y.end - x.end).toFixed(3) })).sort((p, q) => Math.abs(q.off) - Math.abs(p.off)).slice(0, 3),
  missed: truth.filter((w) => !pairs.some(([x]) => x === w)).map((w) => w.text),
  extra: heard.filter((w) => !pairs.some(([, y]) => y === w)).map((w) => w.text),
};
result.pass = result.recall >= 0.9 && result.start_error_s.median <= 0.1 && result.start_error_s.p90 <= 0.2;
console.log(JSON.stringify(result, null, 2));
if (opt.keep) console.log(`kept: ${work}`);
process.exit(result.pass ? 0 : 1);
