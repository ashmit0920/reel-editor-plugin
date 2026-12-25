// Stage 9, Render and deliver: the MP4, an SRT, a cover frame, copied to Exports/.
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { cacheDir, hf } from "../lib/hf.mjs";
import { ffmpeg, measureLoudness, probe } from "../lib/media.mjs";
import { Project, workspaceRoot } from "../lib/project.mjs";
import { ensureDir, loadConfig, log, readJson, round, sha256File, UserError, writeText } from "../lib/util.mjs";

const QUALITY = { draft: "draft", preview: "draft", final: null, standard: "looks", delivery: "delivery", high: "delivery" };

/** How many Chrome workers to render with. The engine's own "auto" picks one on small machines. */
export function renderWorkers(setting = loadConfig("engine").render?.workers, max = loadConfig("engine").render?.max_workers ?? 4, cores = cpus().length) {
  if (Number.isInteger(setting) && setting > 0) return setting;
  if (setting === "auto") return "auto";
  return Math.max(1, Math.min(max, cores - 1));
}

/**
 * The engine mixes voice, music and effects; bring the mix to the delivery level and peak ceiling:
 * one gain for the whole reel, with a limiter for the few peaks that would go over. Each try
 * starts from the engine's own mix and is measured after encoding, because the limiter and the
 * encoder both move the result a little. Only the audio is re-encoded; the picture is copied.
 */
export async function finishAudio(file, { I, TP, duration }) {
  const m = await measureLoudness(file, { I, TP });
  if (!m || !Number.isFinite(Number(m.input_i))) return null;
  const inI = Number(m.input_i);
  const inTP = Number(m.input_tp);
  if (Math.abs(inI - I) <= 0.5 && inTP <= TP) return { changed: false, lufs: inI, true_peak: inTP };
  const mix = file.replace(/\.mp4$/, ".mix.mp4");
  const trim = duration ? `,atrim=end_sample=${Math.round(duration * 48000)}` : "";
  renameSync(file, mix);
  let best = null;
  let passes = 0;
  try {
    let gain = I - inI;
    // Encoding to AAC adds peaks between samples (up to about 1 dB on dense music), so aim lower.
    let ceiling = TP - 1;
    while (passes < 5) {
      passes++;
      const tmp = file.replace(/\.mp4$/, `.try${passes}.mp4`);
      // The limiter works at four times the rate, so it sees the peaks between samples too.
      const af = `volume=${round(gain, 2)}dB,aresample=192000,alimiter=level_in=1:level_out=1:limit=${round(10 ** (Math.max(-20, ceiling) / 20), 4)}:attack=3:release=80:level=false,aresample=48000${trim}`;
      await ffmpeg(["-i", mix, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-af", af, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", tmp]);
      const after = await measureLoudness(tmp, { I, TP });
      const lufs = Number(after?.input_i);
      const peak = Number(after?.input_tp);
      // Never over the peak ceiling matters most, then how close the level is.
      const miss = Math.max(0, peak - TP - 0.2) * 10 + Math.abs(lufs - I);
      if (!best || miss < best.miss) {
        if (best) rmSync(best.tmp, { force: true });
        best = { tmp, miss, lufs, peak };
      } else rmSync(tmp, { force: true });
      if (miss <= 0.4) break;
      gain = Math.min(gain + (I - lufs), I - inI + 20);
      if (peak > TP) ceiling -= peak - TP + 0.2;
    }
    renameSync(best.tmp, file);
    rmSync(mix, { force: true });
  } catch (e) {
    if (!existsSync(file)) renameSync(mix, file);
    throw e;
  }
  return { changed: true, passes, lufs: best.lufs, true_peak: best.peak };
}

export async function render(projectDir, { quality = "final" } = {}) {
  const project = Project.open(projectDir);
  const meta = project.meta;
  if (!project.stageDone("qa") && quality !== "draft") {
    throw new UserError("The layout check hasn't passed yet, so I won't make the final video.", { code: "qa_not_passed" });
  }
  const reel = readJson(project.file("comp", "reel.json"));
  const out = join(ensureDir(project.file("exports")), quality === "draft" ? `${meta.slug}-draft.mp4` : `${meta.slug}.mp4`);
  const started = Date.now();
  const stages = [];
  try {
    const engineQuality = QUALITY[quality] ?? loadConfig("engine").render?.quality ?? "looks";
    await hf(["render", "--quality", engineQuality, "-o", out, "--workers", String(renderWorkers()), "--strict"], {
      cwd: project.file("comp"),
      onStderr: (d) => {
        const m = String(d).match(/(capturing|encoding|mixing|extracting|compiling)[^\n]*/i);
        if (m) stages.push(m[0].slice(0, 80));
      },
    });
  } catch (e) {
    throw new UserError("Making the video didn't finish, but nothing was lost and you can try again.", { cause: e, code: "render_failed" });
  }
  if (!existsSync(out) || statSync(out).size < 10000) throw new UserError("The finished video came out empty, so let's try again.", { code: "render_empty" });
  const target = loadConfig("engine").output;
  const audio = await finishAudio(out, { I: target.loudness_lufs, TP: target.true_peak_db, duration: reel.duration });
  const seconds = round((Date.now() - started) / 1000, 1);
  const info = await probe(out);
  const okSize = info.width === reel.width && info.height === reel.height;
  const okLength = Math.abs(info.duration - reel.duration) < 0.15;
  if (!okSize || !okLength) {
    log("render check failed", { info, expected: { w: reel.width, h: reel.height, d: reel.duration } });
    throw new UserError("The finished video wasn't the right size or length, so I held it back.", { code: "render_mismatch" });
  }
  project.update({ render: { path: out, quality, seconds, duration: info.duration, size_bytes: info.size_bytes, audio } });
  if (quality !== "draft") project.markStage("render", { seconds });
  return { video: out, quality, render_seconds: seconds, duration: info.duration, width: info.width, height: info.height, size_mb: round(info.size_bytes / 1e6, 1), audio };
}

const srtTime = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const p = (x, n = 2) => String(x).padStart(n, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(ms % 1000, 3)}`;
};

/** SRT cues from the caption groups, in normal sentence case. */
export function buildSrt(reel, edlWords, fixes = {}) {
  const byId = new Map(edlWords.map((w) => [w.id, fixes[w.id] ?? w.text]));
  return reel.captions
    .map((g, i) => {
      const text = g.words.map((w) => byId.get(w.id) ?? w.text).filter((t) => String(t).trim()).join(" ").replace(/\s+([,.!?;:])/g, "$1");
      // Subtitles follow the speech, including captions that stepped aside for a title.
      return `${i + 1}\n${srtTime(g.speech_start ?? g.start)} --> ${srtTime(g.end)}\n${text}\n`;
    })
    .join("\n");
}

export async function deliver(projectDir) {
  const project = Project.open(projectDir);
  const meta = project.meta;
  if (!project.stageDone("render")) throw new UserError("The final video hasn't been made yet.", { code: "not_rendered" });
  const video = meta.render.path;
  const reel = readJson(project.file("comp", "reel.json"));
  const plan = readJson(project.file("plan.json"));
  const edl = readJson(project.file("edl.json"));
  const base = video.replace(/\.mp4$/, "");
  writeText(`${base}.srt`, buildSrt(reel, edl.words, plan.caption_fixes));
  const hook = reel.titles.find((t) => t.kind === "hook");
  const coverAt = hook ? Math.min(hook.end - 0.2, hook.start + 1.0) : Math.min(reel.duration / 3, 3);
  await ffmpeg(["-v", "error", "-ss", String(round(coverAt, 2)), "-i", video, "-frames:v", "1", "-q:v", "2", `${base}-cover.jpg`]);
  if (plan.post_caption) writeText(`${base}-caption.txt`, `${plan.post_caption.trim()}\n`);

  const exportsDir = ensureDir(join(workspaceRoot(), "Exports"));
  const files = [video, `${base}.srt`, `${base}-cover.jpg`, ...(plan.post_caption ? [`${base}-caption.txt`] : [])];
  const delivered = [];
  for (const f of files) {
    const dest = join(exportsDir, f.split(/[\\/]/).pop());
    copyFileSync(f, dest);
    delivered.push(dest);
  }
  // The promise: the original clip is untouched.
  const original = meta.original;
  const originalIntact = existsSync(original.path) ? (await sha256File(original.path)) === original.sha256 : null;
  // The engine's extracted frames are only a speed-up for the next video; they can run to
  // hundreds of MB per reel, so they go once the reel is out.
  const freed = clearFrameCache();
  project.markStage("deliver", { files: delivered, original_intact: originalIntact, cache_freed_mb: freed });
  return { files: delivered, original_intact: originalIntact };
}

/** Empty the engine's frame cache (our own folder, never the engine's shared one). MB freed. */
export function clearFrameCache() {
  const dir = cacheDir("frames");
  let bytes = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else bytes += statSync(p).size;
    }
  };
  walk(dir);
  rmSync(dir, { recursive: true, force: true });
  return round(bytes / 1e6, 1);
}
