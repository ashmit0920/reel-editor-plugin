// Stage 2, Normalise: a 1080x1920, constant-frame-rate working copy with the face framed,
// rotation fixed and speech levelled to about -14 LUFS. Also measures where the face is.
import { existsSync } from "node:fs";
import { cpus } from "node:os";
import { hf } from "../lib/hf.mjs";
import { ffmpeg, measureLoudness, probe } from "../lib/media.mjs";
import { Project } from "../lib/project.mjs";
import { trackFaces } from "../lib/faces.mjs";
import { clamp, ensureDir, loadConfig, log, median, parseLastJson, pluginPath, round, run, UserError, writeJson } from "../lib/util.mjs";

const even = (x) => Math.max(2, Math.round(x / 2) * 2);

/**
 * Faces over a video, as pixels of a `width`x`height` frame, sampled every `every` seconds and
 * split across CPU cores; run it on the small analysis copy, as the cost is per sampled frame.
 * Every face found is kept, minus the ones that flicker (see lib/faces.mjs): `boxes` is the
 * speaker's face per sample and `others` anyone else in shot.
 */
export async function measureFaces(video, { every = 0.5, duration, width, height, workers = Math.max(1, Math.min(4, cpus().length)) }) {
  const total = Math.max(2, Math.floor(duration / every) + 1);
  const per = Math.ceil(total / workers);
  const parts = [];
  for (let k = 0; k < workers; k++) {
    const first = k * per;
    const last = Math.min(total - 1, first + per - 1);
    if (first > last) break;
    parts.push({ start: round(first * every, 3), count: last - first + 1 });
  }
  const worker = pluginPath("scripts", "lib", "face-worker.mjs");
  const results = await Promise.all(parts.map((p) =>
    run(process.execPath, [worker, video, String(p.start), String(p.count), String(every), String(width), String(height)], { check: false })
      .then((r) => (r.code === 0 ? parseLastJson(r.stdout) : null))
      .catch(() => null),
  ));
  let samples;
  let detector;
  if (results.every(Boolean)) {
    detector = results[0].detector;
    samples = results.flatMap((r) => r.samples);
  } else {
    // Without the engine's detector to hand, its face command: the tallest face per frame.
    detector = "engine-command";
    const old = await Promise.all(parts.map((p) => {
      const end = round(Math.min(duration - 0.05, p.start + (p.count - 1) * every), 3);
      const args = ["measure", "face", video, "--start", String(p.start), "--end", String(Math.max(end, p.start + 0.01)), "--samples", String(p.count)];
      return hf(args, { json: true, check: false }).then((r) => r.data);
    }));
    samples = old.flatMap((d) => (d?.boxes || []).map((b) => ({ t: b.t, boxes: [b.box] })));
  }
  const px = (b) => ({
    x: round(b[0] * width, 1),
    y: round(b[1] * height, 1),
    w: round(b[2] * width, 1),
    h: round(b[3] * height, 1),
    ...(b[4] !== undefined ? { score: b[4] } : {}),
  });
  const seen = samples.map((s) => ({ t: s.t, boxes: s.boxes.map(px) })).sort((a, b) => a.t - b.t);
  const { boxes, others, dropped } = trackFaces(seen);
  return { sampled: seen.length, found: boxes.length, every, detector, boxes, others, dropped };
}

/** Where to crop a frame of `w`x`h` to 9:16 so the face stays in shot. */
export function planCrop(w, h, faceCenter) {
  const target = 9 / 16;
  const aspect = w / h;
  if (Math.abs(aspect - target) < 0.01) return null;
  if (aspect > target) {
    const cw = Math.min(even(h * target), w - (w % 2));
    const cx = faceCenter ? faceCenter.x : w / 2;
    const x = even(clamp(cx - cw / 2, 0, w - cw));
    return { w: cw, h: h - (h % 2), x: Math.min(x, w - cw), y: 0 };
  }
  const ch = Math.min(even(w / target), h - (h % 2));
  // Keep the face about 40% from the top, the usual talking-head framing.
  const cy = faceCenter ? faceCenter.y + 0.1 * ch : h / 2;
  const y = even(clamp(cy - ch / 2, 0, h - ch));
  return { w: w - (w % 2), h: ch, x: 0, y: Math.min(y, h - ch) };
}

export async function normalise(projectDir) {
  const project = Project.open(projectDir);
  const meta = project.meta;
  const out = loadConfig("engine").output;
  const src = meta.source.path;
  const info = meta.probe;
  ensureDir(project.file("work"));

  // 1. Framing: find the face in the original framing first.
  let crop = null;
  let faceCenter = null;
  if (Math.abs(info.width / info.height - 9 / 16) >= 0.01) {
    const faces = await measureFaces(src, { every: Math.max(1, info.duration / 12), duration: info.duration, width: info.width, height: info.height });
    if (faces.found) {
      faceCenter = {
        x: median(faces.boxes.map((b) => b.x + b.w / 2)),
        y: median(faces.boxes.map((b) => b.y + b.h / 2)),
      };
    }
    crop = planCrop(info.width, info.height, faceCenter);
    log("framing", { faceCenter, crop });
  }

  // 2. Loudness, measured over the whole clip.
  const loud = await measureLoudness(src, { I: out.loudness_lufs, TP: out.true_peak_db });
  const ln = loud
    ? `loudnorm=I=${out.loudness_lufs}:TP=${out.true_peak_db}:LRA=11:measured_I=${loud.input_i}:measured_TP=${loud.input_tp}:measured_LRA=${loud.input_lra}:measured_thresh=${loud.input_thresh}:offset=${loud.target_offset}:linear=true`
    : `loudnorm=I=${out.loudness_lufs}:TP=${out.true_peak_db}:LRA=11`;

  const vf = [
    crop ? `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}` : null,
    `scale=${out.width}:${out.height}:force_original_aspect_ratio=increase:flags=lanczos`,
    `crop=${out.width}:${out.height}`,
    `fps=${out.fps}`,
    "setsar=1",
    "format=yuv420p",
  ].filter(Boolean).join(",");

  const proxy = project.file("work", "proxy.mp4");
  try {
    await ffmpeg([
      "-i", src,
      "-map", "0:v:0", "-map", "0:a:0",
      "-vf", vf,
      "-af", `${ln},aresample=48000`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
      "-g", String(out.keyframe_every_frames), "-keyint_min", String(out.keyframe_every_frames),
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
      "-movflags", "+faststart",
      proxy,
      // A small copy for measuring the face quickly.
      "-map", "0:v:0", "-an",
      "-vf", vf.replace(`scale=${out.width}:${out.height}`, "scale=360:640").replace(`crop=${out.width}:${out.height}`, "crop=360:640").replace(`fps=${out.fps}`, "fps=10"),
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-g", "5",
      project.file("work", "analysis.mp4"),
    ]);
  } catch (e) {
    throw new UserError("I couldn't prepare your clip for editing.", { cause: e, code: "normalise_failed" });
  }
  await ffmpeg(["-v", "error", "-i", proxy, "-vn", "-ac", "1", "-ar", "16000", project.file("work", "speech.wav")]);

  const proxyInfo = await probe(proxy);

  // 3. Where the face is over time in the working copy (every half second).
  const qa = loadConfig("engine").qa;
  const faces = await measureFaces(project.file("work", "analysis.mp4"), {
    every: qa.sample_every_s,
    duration: proxyInfo.duration,
    width: out.width,
    height: out.height,
  });
  writeJson(project.file("work", "faces.json"), {
    space: "source",
    width: out.width,
    height: out.height,
    ...faces,
  });

  project.update({
    proxy: { path: proxy, duration: proxyInfo.duration, fps: out.fps, width: out.width, height: out.height },
    framing: { crop, face_center: faceCenter, reframed: Boolean(crop) },
    loudness: loud ? { input_lufs: Number(loud.input_i), target_lufs: out.loudness_lufs } : null,
  });
  project.markStage("normalise", { faces_found: faces.found, faces_sampled: faces.sampled });
  return {
    proxy,
    duration: proxyInfo.duration,
    reframed: Boolean(crop),
    faces_found: faces.found,
    faces_sampled: faces.sampled,
    exists: existsSync(proxy),
  };
}
