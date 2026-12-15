// Stage 3, Transcribe: word-level timestamps, on this computer, to transcript.json.
// Parakeet first (keeps filler words and repeats, which the cut list needs), whisper as fallback.
import { hf } from "../lib/hf.mjs";
import { decodePcm, energyEnvelope } from "../lib/media.mjs";
import { Project } from "../lib/project.mjs";
import { speechThreshold } from "../lib/cutlist.mjs";
import { ensureDir, loadConfig, log, readJson, round, UserError, writeJson } from "../lib/util.mjs";

const NON_WORD = /^[\s♪�.,!?;:"'()\-–—…]*$/;

/** Clean an engine's raw word list into our transcript words. */
export function cleanWords(raw, duration) {
  const words = [];
  let last = 0;
  for (const w of raw) {
    const text = String(w.text ?? w.word ?? "").trim();
    if (!text || NON_WORD.test(text)) continue;
    let start = Math.max(Number(w.start), last);
    let end = Math.max(Number(w.end), start + 0.02);
    if (duration) {
      if (start >= duration) continue;
      end = Math.min(end, duration);
    }
    words.push({ text, start: round(start, 3), end: round(end, 3) });
    last = start;
  }
  return words.map((w, i) => ({ id: `w${i}`, ...w }));
}

/**
 * Pull each word's end back to where its sound stops. The engine runs a sentence's last word on
 * through the pause after it, which would hide that pause from the cut list and hold captions
 * too long. A short tail is kept so soft endings ("-s", "-f") are not clipped.
 */
export function tightenEnds(words, energy, { minDur = 0.12, tail = 0.06, minTrim = 0.08 } = {}) {
  if (!energy?.db?.length || !words.length) return words;
  const hop = energy.hop_ms / 1000;
  const thr = speechThreshold(words, energy);
  return words.map((w) => {
    const floor = w.start + minDur;
    let t = w.end;
    // Voiced means 30 ms in a row above the threshold, so a noise spike doesn't count.
    const voiced = (k) => [k, k - 1, k - 2].every((j) => (energy.db[j] ?? -120) > thr);
    while (t - hop >= floor && !voiced(Math.floor((t - hop) / hop))) t -= hop;
    const end = round(Math.max(floor, Math.min(w.end, t + tail)), 3);
    return w.end - end >= minTrim ? { ...w, end, heard_end: w.end } : w;
  });
}

/** Drop words that start inside a long silent tail (an engine inventing "Thank you."). */
export function dropTailHallucinations(words, energy, { thresholdDb = -45, minTail = 0.6 } = {}) {
  if (!energy?.db?.length || !words.length) return words;
  const hop = energy.hop_ms / 1000;
  let lastVoiced = 0;
  for (let i = energy.db.length - 1; i >= 0; i--) {
    if (energy.db[i] > thresholdDb) {
      lastVoiced = (i + 1) * hop;
      break;
    }
  }
  const total = energy.db.length * hop;
  if (total - lastVoiced < minTail) return words;
  return words.filter((w) => w.start < lastVoiced + 0.15);
}

async function runEngine(audio, workDir, engine, cfg) {
  const args = ["transcribe", audio, "-d", workDir, "--json", "--engine", engine];
  if (engine === "whisper") args.push("--model", cfg.whisper_model, "--language", "en");
  const res = await hf(args, { json: true });
  if (!res.data?.ok) throw new Error(`transcribe returned ${JSON.stringify(res.data)}`);
  return res.data;
}

export async function transcribe(projectDir) {
  const project = Project.open(projectDir);
  const meta = project.meta;
  const cfg = loadConfig("engine").transcribe;
  const audio = project.file("work", "speech.wav");
  const workDir = ensureDir(project.file("work", "transcribe"));

  let result;
  let engineUsed = cfg.engine;
  try {
    if (cfg.engine === "parakeet") await hf(["models", "install", "parakeet"], { check: false });
    result = await runEngine(audio, workDir, cfg.engine, cfg);
  } catch (e) {
    log("primary transcription failed, falling back", String(e));
    engineUsed = cfg.fallback_engine;
    try {
      result = await runEngine(audio, workDir, cfg.fallback_engine, cfg);
    } catch (e2) {
      throw new UserError("I couldn't make out the words in your clip.", { cause: e2, code: "transcribe_failed" });
    }
  }

  const pcm = await decodePcm(audio, 16000);
  const energy = energyEnvelope(pcm, 16000, 10);
  writeJson(project.file("work", "energy.json"), energy);

  const raw = readJson(result.transcriptPath);
  const duration = meta.proxy.duration;
  let words = cleanWords(Array.isArray(raw) ? raw : raw.words || [], duration);
  words = dropTailHallucinations(words, energy);
  words = tightenEnds(words, energy);
  if (words.length < 3) {
    throw new UserError("I couldn't hear enough speech in this clip to caption it.", { code: "no_speech" });
  }
  const transcript = {
    engine: result.engine || engineUsed,
    model: result.model || null,
    language: result.detectedLanguage || "en",
    duration,
    words: words.map((w, i) => ({ ...w, id: `w${i}` })),
  };
  transcript.text = transcript.words.map((w) => w.text).join(" ");
  writeJson(project.file("transcript.json"), transcript);
  project.markStage("transcribe", { engine: transcript.engine, words: transcript.words.length });
  return { words: transcript.words.length, engine: transcript.engine, text: transcript.text };
}
