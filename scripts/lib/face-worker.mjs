// Every face found in one CPU core's share of a video's samples.
// Usage: node face-worker.mjs <video> <start> <count> <every> <width> <height>
// Samples `count` frames, `every` seconds apart from `start`, of a video shown at width x height.
// Prints {detector, frames_sampled, samples: [{t, boxes: [[x, y, w, h, score?], ...]}]}, boxes as
// shares of the frame (the units the engine's face command uses).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { engineDetector, YUNET_MODEL } from "./faces.mjs";

const [video, start, count, every, width, height] = process.argv.slice(2);
const n = Number(count);
const step = Number(every);
const t0 = Number(start);
const round = (v) => Math.round(v * 10000) / 10000;

/** Frames as packed BGR pixels at w x h, `step` seconds apart. */
function frames(w, h) {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-nostdin", "-v", "error", "-ss", String(t0), "-i", video, "-t", String(n * step + 0.05),
      "-an", "-vf", `fps=${1 / step},scale=${w}:${h}:flags=area`, "-frames:v", String(n), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"];
    const p = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let err = "";
    p.stdout.on("data", (c) => chunks.push(c));
    p.stderr.on("data", (c) => (err += c));
    p.on("error", reject);
    p.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg ${code}: ${err.slice(-500)}`));
      const raw = Buffer.concat(chunks);
      const size = w * h * 3;
      const out = [];
      for (let i = 0; i + size <= raw.length; i += size) out.push(raw.subarray(i, i + size));
      resolve(out);
    });
  });
}

const even = (v) => Math.max(2, Math.round(v / 2) * 2);

/**
 * YuNet at two sizes: the long side at 640 px finds faces down to a few percent of the frame;
 * at 320 px it also finds close-ups too big for the first pass (the model sees faces of about
 * 10 to 300 px).
 */
async function yunet(det) {
  if (!det.loadOpenCv) throw new Error("no OpenCV loader");
  const cv = await det.loadOpenCv(() => {});
  try {
    cv.FS_createDataFile("/", "rs-yunet.onnx", readFileSync(YUNET_MODEL), true, false, false);
  } catch {
    // Already there from an earlier call in this process.
  }
  const W = Number(width);
  const H = Number(height);
  const long = Math.max(W, H);
  const found = [];
  for (const side of [640, 320]) {
    const w = even((W * side) / long);
    const h = even((H * side) / long);
    const pics = await frames(w, h);
    const yn = new cv.FaceDetectorYN("/rs-yunet.onnx", "", new cv.Size(w, h), 0.6, 0.3, 20);
    try {
      pics.forEach((px, i) => {
        const img = cv.matFromArray(h, w, cv.CV_8UC3, px);
        const res = new cv.Mat();
        try {
          yn.detect(img, res);
          found[i] ??= { t: round(t0 + i * step), boxes: [] };
          for (let r = 0; r < res.rows; r++) {
            const v = res.data32F.slice(r * 15, r * 15 + 15);
            // A face running off the edge is clipped to the frame, not pushed inside it.
            const x0 = Math.max(0, v[0] / w);
            const y0 = Math.max(0, v[1] / h);
            const x1 = Math.min(1, (v[0] + v[2]) / w);
            const y1 = Math.min(1, (v[1] + v[3]) / h);
            if (x1 <= x0 || y1 <= y0) continue;
            const box = [x0, y0, x1 - x0, y1 - y0].map(round);
            found[i].boxes.push([...box, Math.round(v[14] * 100) / 100]);
          }
        } finally {
          img.delete();
          res.delete();
        }
      });
    } finally {
      yn.delete();
    }
  }
  // The same face found at both sizes is one face: keep the surer box.
  for (const f of found) {
    const kept = [];
    for (const b of f.boxes.sort((a, c) => c[4] - a[4])) {
      const cx = b[0] + b[2] / 2;
      const cy = b[1] + b[3] / 2;
      if (!kept.some((k) => Math.abs(k[0] + k[2] / 2 - cx) < k[2] / 2 && Math.abs(k[1] + k[3] / 2 - cy) < k[3] / 2)) kept.push(b);
    }
    f.boxes = kept;
  }
  return found;
}

/** The engine's own detector, every box it finds, at the same moments. */
async function engine(det) {
  const end = t0 + (n - 1) * step;
  const res = await det.faceBoxes(det.probeVideo(video, { guarded: true }), t0, Math.max(end, t0 + 0.01), n);
  return res.map((f) => ({ t: f.t, boxes: f.boxes.map((b) => b.map(round)) }));
}

const det = await engineDetector();
if (!det) {
  console.error("face detector not found in the engine");
  process.exit(3);
}
// The engine reports progress on stdout; keep stdout for the answer.
const out = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => process.stderr.write(chunk, ...rest);
let detector = "yunet";
let samples;
try {
  samples = await yunet(det);
} catch (e) {
  console.error(`YuNet unavailable (${e.message || e}); using the engine's detector`);
  detector = "engine";
  samples = await engine(det);
}
out(JSON.stringify({ detector, frames_sampled: samples.length, samples }) + "\n");
process.exit(0);
