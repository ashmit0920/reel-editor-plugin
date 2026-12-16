// Faces over time. Faces are found with YuNet, a small face-finding network (bundled under
// models/yunet, MIT), run on the engine's own copy of OpenCV. The engine's older detector stays
// as a fallback; it finds every face-like patch in a frame, and its own `measure face` keeps the
// tallest, which on a busy background (equipment, a patterned wall, a hand) is sometimes a patch
// that isn't a face. So whichever detector ran, every detection is kept, the ones that flicker
// (seen in one frame, nowhere near the next) are dropped, and the steady ones are kept: the
// speaker's face, and anyone else in shot.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveHyperframes } from "./hf.mjs";
import { pluginPath } from "./util.mjs";

export const YUNET_MODEL = pluginPath("models", "yunet", "face_detection_yunet_2023mar.onnx");

/** The file a module imports `name` from, read off its import lines. */
function importedFrom(file, name) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(\.\/[^"]+)"/g)) {
    if (m[1].split(",").map((s) => s.trim()).includes(name)) return join(dirname(file), m[2]);
  }
  return null;
}

/**
 * The engine's face tools, imported from the pinned engine's own files: its face command names
 * the files that hold `faceBoxes` and `probeVideo`, and that one names OpenCV's loader. Null
 * when they can't be found (an engine run through npx, or a version laid out differently);
 * callers then fall back to the command.
 */
export async function engineDetector() {
  const { source } = resolveHyperframes();
  if (!source.endsWith(".mjs")) return null;
  const dist = join(dirname(source), "..", "dist");
  if (!existsSync(dist)) return null;
  const cmd = readdirSync(dist).find((f) => /^face-[\w-]+\.js$/.test(f));
  if (!cmd) return null;
  const boxesFile = importedFrom(join(dist, cmd), "faceBoxes");
  const probeFile = importedFrom(join(dist, cmd), "probeVideo");
  if (!boxesFile || !probeFile) return null;
  const cvFile = importedFrom(boxesFile, "loadOpenCv");
  const [a, b, c] = await Promise.all([boxesFile, probeFile, cvFile].map((f) => (f ? import(pathToFileURL(f).href) : {})));
  if (typeof a.faceBoxes !== "function" || typeof b.probeVideo !== "function") return null;
  return { faceBoxes: a.faceBoxes, probeVideo: b.probeVideo, loadOpenCv: typeof c.loadOpenCv === "function" ? c.loadOpenCv : null };
}

const centre = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Two detections that are the same face: close together and about the same size. */
export function sameFace(a, b, { near = 0.5, ratio = 1.6 } = {}) {
  const ca = centre(a);
  const cb = centre(b);
  const h = Math.max(a.h, b.h);
  const r = a.h > b.h ? a.h / b.h : b.h / a.h;
  return Math.hypot(ca.x - cb.x, ca.y - cb.y) <= near * h && r <= ratio;
}

const med = (v) => [...v].sort((x, y) => x - y)[v.length >> 1];

/**
 * From every detection per sample ({t, boxes: [{x, y, w, h, score?}]}) to the faces worth
 * avoiding. A detection is kept when the same face is seen in another sample within `reach`
 * seconds, when it sits where the speaker usually is, or when the detector is sure of it (a score
 * of `sure` or more; only YuNet gives scores). Returns `boxes`, the speaker's face per sample (the
 * steadiest, then the tallest), `others`, any other face kept, and how many were dropped.
 */
export function trackFaces(samples, { reach = 1.0, sure = 0.85 } = {}) {
  const support = samples.map((s, i) =>
    s.boxes.map((d) => {
      let n = 0;
      for (let j = 0; j < samples.length; j++) {
        if (j === i || Math.abs(samples[j].t - s.t) > reach) continue;
        if (samples[j].boxes.some((e) => sameFace(d, e))) n++;
      }
      return n;
    }),
  );
  // Where the speaker usually is: the steadiest detection of each sample, over the whole clip.
  const firsts = [];
  samples.forEach((s, i) => {
    let best = -1;
    s.boxes.forEach((d, k) => {
      if (support[i][k] > 0 && (best < 0 || support[i][k] > support[i][best] || (support[i][k] === support[i][best] && d.h > s.boxes[best].h))) best = k;
    });
    if (best >= 0) firsts.push(s.boxes[best]);
  });
  const usual = firsts.length ? { x: med(firsts.map((b) => b.x)), y: med(firsts.map((b) => b.y)), w: med(firsts.map((b) => b.w)), h: med(firsts.map((b) => b.h)) } : null;

  const boxes = [];
  const others = [];
  let dropped = 0;
  samples.forEach((s, i) => {
    const kept = [];
    s.boxes.forEach((d, k) => {
      const steady = support[i][k] > 0 || (d.score ?? 0) >= sure || (usual && sameFace(d, usual, { near: 0.75, ratio: 2 }));
      if (steady) kept.push({ d, n: support[i][k] });
      else dropped++;
    });
    if (!kept.length) return;
    kept.sort((a, b) => b.n - a.n || b.d.h - a.d.h);
    boxes.push({ t: s.t, ...kept[0].d });
    for (const o of kept.slice(1)) {
      // The same face found twice (frontal and profile) is one face.
      if (!sameFace(o.d, kept[0].d)) others.push({ t: s.t, ...o.d });
    }
  });
  return { boxes, others, dropped };
}
