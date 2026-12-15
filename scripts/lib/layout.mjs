// Safe areas, text slots, face boxes over time and the camera's zoom. Pure geometry, shared by
// the composer (to place text) and the checker (to verify the rendered frames).
import { loadConfig, median, round } from "./util.mjs";

export function safeZones() {
  return loadConfig("safe-zones");
}

/** The area text must stay inside, for a profile, as { x0, y0, x1, y1 } in pixels. */
export function safeRect(profileName, overrides = null) {
  const cfg = safeZones();
  const prof = cfg.profiles[profileName || cfg.default] || cfg.profiles[cfg.default];
  const m = { ...prof.margins, ...(overrides || {}) };
  return { x0: m.left, y0: m.top, x1: cfg.canvas.width - m.right, y1: cfg.canvas.height - m.bottom, profile: profileName || cfg.default };
}

/** A named slot, clipped to the safe area and centred on the frame. */
export function zoneRect(name, safe) {
  const cfg = safeZones();
  const z = cfg.zones[name];
  if (!z) throw new Error(`Unknown zone ${name}`);
  const inset = Math.max(safe.x0, cfg.canvas.width - safe.x1);
  const y0 = Math.max(z.y, safe.y0);
  const y1 = Math.min(z.y + z.h, safe.y1);
  return { name, x: inset, y: y0, w: cfg.canvas.width - 2 * inset, h: Math.max(0, y1 - y0) };
}

export const intersects = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function inside(box, safe, tol = 1) {
  return box.x >= safe.x0 - tol && box.y >= safe.y0 - tol && box.x + box.w <= safe.x1 + tol && box.y + box.h <= safe.y1 + tol;
}

/** Grow a face box by a share of the frame on each side. */
export function withMargin(box, margin, canvas = { width: 1080, height: 1920 }) {
  const mx = margin * canvas.width;
  const my = margin * canvas.height;
  return { x: box.x - mx, y: box.y - my, w: box.w + 2 * mx, h: box.h + 2 * my };
}

/** Faces measured on the working copy, moved onto the edited reel's clock. */
export function facesOnOutput(faces, timemap) {
  const out = [];
  for (const b of faces.boxes || []) {
    const t = timemap.toOut(b.t);
    if (t !== null) out.push({ ...b, t });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function medianFace(boxes) {
  if (!boxes.length) return null;
  return { x: median(boxes.map((b) => b.x)), y: median(boxes.map((b) => b.y)), w: median(boxes.map((b) => b.w)), h: median(boxes.map((b) => b.h)) };
}

/**
 * Face boxes that matter over [a, b]: every sample inside, plus the nearest on each side
 * (within `reach` s). With nothing near, the typical face for the whole reel, to stay safe.
 */
export function facesInWindow(boxes, a, b, { reach = 0.75, fallback = null } = {}) {
  const inWin = boxes.filter((f) => f.t >= a && f.t <= b);
  const before = [...boxes].reverse().find((f) => f.t < a && a - f.t <= reach);
  const after = boxes.find((f) => f.t > b && f.t - b <= reach);
  const list = [...(before ? [before] : []), ...inWin, ...(after ? [after] : [])];
  if (!list.length && fallback) return [fallback];
  return list;
}

/**
 * The face area a text block shown from `start` to `end` must stay clear of: every face sample in
 * its window plus one either side, each zoomed as far as the camera goes around that sample, grown
 * by the margin. The composer places with this and the checker verifies with it, so both agree.
 */
export function faceZones(faces, pieces, origin, margin, start, end, { canvas, fallback = null, every = 0.5 } = {}) {
  const near = faces.filter((f) => f.t >= start - every && f.t <= end + every);
  const list = near.length ? near : fallback ? [{ ...fallback, t: start }] : [];
  return list.map((f) => {
    const a = Math.min(Math.max(f.t - every / 2, start), end);
    const b = Math.min(Math.max(f.t + every / 2, start), end);
    const s = maxScale(pieces, a, Math.max(a, b));
    return { ...withMargin(scaleBox(f, s, origin), margin, canvas), t: f.t };
  });
}

/** The largest overlap between a box and any of the face zones, and when. */
export function worstFaceOverlap(zones, box) {
  let area = 0;
  let at = null;
  for (const z of zones) {
    const a = overlapArea(z, box);
    if (a > area) {
      area = a;
      at = z.t;
    }
  }
  return { area, at };
}

/** The camera's zoom as non-overlapping pieces, so it can be evaluated anywhere. */
export function scaleAt(pieces, t) {
  for (const p of pieces) {
    if (t >= p.t0 - 1e-6 && t < p.t1) {
      const u = p.t1 > p.t0 ? (t - p.t0) / (p.t1 - p.t0) : 1;
      return p.s0 + (p.s1 - p.s0) * ease(p.ease, u);
    }
  }
  return pieces.length ? pieces.at(-1).s1 : 1;
}

export function maxScale(pieces, a, b, step = 0.05) {
  let m = scaleAt(pieces, a);
  for (let t = a; t <= b; t += step) m = Math.max(m, scaleAt(pieces, t));
  return Math.max(m, scaleAt(pieces, b));
}

function ease(name, u) {
  switch (name) {
    case "none":
      return u;
    case "sine.inOut":
      return -(Math.cos(Math.PI * u) - 1) / 2;
    case "power2.out":
      return 1 - (1 - u) ** 3;
    case "power2.in":
      return u ** 3;
    case "power2.inOut":
      return u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
    default:
      return u;
  }
}

/** Where a box lands when the camera scales by `s` around `origin`. */
export function scaleBox(box, s, origin) {
  return {
    x: round(origin.x + (box.x - origin.x) * s, 1),
    y: round(origin.y + (box.y - origin.y) * s, 1),
    w: round(box.w * s, 1),
    h: round(box.h * s, 1),
  };
}

/** Union of boxes. */
export function unionBox(boxes) {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
