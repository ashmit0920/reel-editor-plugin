// Shared test helpers: temp folders, a tiny synthetic clip, deterministic fake speech.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../../scripts/lib/util.mjs";

export function tempDir(prefix = "rs-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A small clip with picture and a tone: `seconds` long, `w`x`h`, optional no audio. */
export async function makeClip(file, { seconds = 4, w = 320, h = 568, audio = true } = {}) {
  const args = ["-hide_banner", "-nostdin", "-y", "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=30:duration=${seconds}`];
  if (audio) args.push("-f", "lavfi", "-i", `sine=frequency=330:sample_rate=48000:duration=${seconds}`);
  args.push("-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p");
  if (audio) args.push("-c:a", "aac", "-shortest");
  args.push(file);
  await run("ffmpeg", args);
  return file;
}

/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VOCAB = "the idea of a model is great people said it should not work but it works open platforms standards content licenses community remarkable education healthcare government languages preserve important".split(" ");

/** Fake transcript words: fast and slow talkers, pauses, sentence ends. */
export function fakeWords(n = 400, seed = 7) {
  const r = rng(seed);
  const words = [];
  let t = 0.3;
  for (let i = 0; i < n; i++) {
    const dur = 0.08 + r() * 0.5;
    let text = VOCAB[Math.floor(r() * VOCAB.length)];
    if (r() < 0.04) text = "extraordinarily-long-compound";
    if (r() < 0.08) text += ".";
    else if (r() < 0.06) text += ",";
    words.push({ id: `w${i}`, text, start: Math.round(t * 1000) / 1000, end: Math.round((t + dur) * 1000) / 1000 });
    t += dur + (r() < 0.15 ? r() * 0.9 : r() * 0.08);
  }
  return words;
}

export const linenLook = async () => (await import("../../scripts/lib/look.mjs")).loadLook("linen").look;
