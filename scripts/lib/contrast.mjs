// Can the text be read? The picture behind each caption, sampled from the small analysis copy
// of the clip (same framing as the reel, on the original clock), against the text colour.
import { existsSync } from "node:fs";
import { runBuffer } from "./util.mjs";

/** Relative luminance (WCAG) of a #rrggbb colour. */
export function hexLum(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex).trim());
  if (!m) return 1;
  const [r, g, b] = m.slice(1).map((h) => {
    const c = parseInt(h, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

/** Decode a video to small grey frames: { fps, w, h, frames: Uint8Array[] }. */
export async function loadFrames(video, { fps = 5, w = 90, h = 160 } = {}) {
  if (!existsSync(video)) return null;
  const buf = await runBuffer("ffmpeg", ["-hide_banner", "-nostdin", "-v", "error", "-i", video, "-vf", `fps=${fps},scale=${w}:${h}:flags=area,format=gray`, "-f", "rawvideo", "-"]);
  const size = w * h;
  const frames = [];
  for (let o = 0; o + size <= buf.length; o += size) frames.push(new Uint8Array(buf.buffer, buf.byteOffset + o, size));
  return { fps, w, h, frames };
}

/** Luminance of grey value (limited range Y) as relative luminance. */
const yToLum = (y) => {
  const v = Math.min(1, Math.max(0, (y - 16) / 219));
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/**
 * Luminance behind `box` (in reel pixels, canvas W x H) at source time `t`: the `pct`
 * percentile, so a bright patch behind part of the text counts. The analysis frames are small
 * (a caption is about six rows tall in them), so the brightest 10% stands for what the eye sees.
 */
export function regionLum(clip, t, box, { width = 1080, height = 1920, pct = 0.9 } = {}) {
  const i = Math.min(clip.frames.length - 1, Math.max(0, Math.round(t * clip.fps)));
  const f = clip.frames[i];
  if (!f) return null;
  const sx = clip.w / width;
  const sy = clip.h / height;
  const x0 = Math.max(0, Math.floor(box.x * sx));
  const y0 = Math.max(0, Math.floor(box.y * sy));
  const x1 = Math.min(clip.w, Math.ceil((box.x + box.w) * sx));
  const y1 = Math.min(clip.h, Math.ceil((box.y + box.h) * sy));
  const vals = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) vals.push(f[y * clip.w + x]);
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  return yToLum(vals[Math.min(vals.length - 1, Math.floor(vals.length * pct))]);
}
