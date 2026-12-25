// Stage 7, Compose: write the HyperFrames composition for this reel from the look, the
// transcript, the cut and the plan. Output: <project>/comp/ (index.html + compositions/ + assets/)
// and comp/reel.json, the layout record the checker verifies against.
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, linkSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { displayText, groupWords, pickEmphasis, timeGroups } from "../lib/captions.mjs";
import { effectFile, effectSize, FULL_FRAME, hookEndOf, loadEffect } from "../lib/effects.mjs";
import { engineDir, hf } from "../lib/hf.mjs";
import { loadLook, lookFonts } from "../lib/look.mjs";
import { faceZones, facesInWindow, facesOnOutput, intersects, medianFace, safeRect, worstFaceOverlap, zoneRect } from "../lib/layout.mjs";
import { Project } from "../lib/project.mjs";
import { musicFile, sfxFile } from "../lib/sound.mjs";
import { TimeMap } from "../lib/timemap.mjs";
import { ensureDir, loadConfig, readJson, round, UserError, writeJson, writeText } from "../lib/util.mjs";
import { contentWords } from "./plan.mjs";

const W = 1080;
const H = 1920;
const GSAP_VERSION = "3.15.0";
const GSAP_CDN = `https://cdn.jsdelivr.net/npm/gsap@${GSAP_VERSION}/dist/gsap.min.js`;

// Unicode ranges of the font subsets looks ship (the Google Fonts / Fontsource split).
const RANGES = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF",
};

/** @font-face rules for the look's bundled fonts, served from the reel's own assets/fonts. */
export function fontFaces(look, base = "assets/fonts", dir = null) {
  return lookFonts(look, dir).fonts
    .flatMap((f) => Object.entries(f.files).map(([subset, file]) => `@font-face { font-family: '${f.face}'; font-style: ${f.style}; font-weight: ${f.weight}; font-display: block; src: url('${base}/${basename(file)}') format('woff2'); unicode-range: ${RANGES[subset] || RANGES.latin}; }`))
    .join("\n");
}

/** Copy the font files a look needs into a reel's (or preview's) assets folder. */
export function copyFonts(look, dir, dest) {
  ensureDir(dest);
  for (const f of lookFonts(look, dir).fonts) for (const file of Object.values(f.files)) copyFileSync(file, join(dest, basename(file)));
}

/** The CSS family to use for one of the look's type roles: its bundled face. */
function familyFor(look, role) {
  const fam = (look.type[role] || look.type.body).family;
  return lookFonts(look).fonts.find((f) => f.family === fam)?.face || fam;
}

/**
 * GSAP from the person's own engine install (the engine ships a copy), copied into the reel so
 * making the video needs no network. Falls back to the CDN the engine's own templates use.
 */
export function localGsap(comp) {
  const src = join(engineDir(), "node_modules", "hyperframes", "dist", "vendor", "npm", `gsap@${GSAP_VERSION}`, "dist", "gsap.min.js");
  if (!existsSync(src)) return GSAP_CDN;
  ensureDir(join(comp, "assets", "vendor"));
  copyFileSync(src, join(comp, "assets", "vendor", "gsap.min.js"));
  return "assets/vendor/gsap.min.js";
}

/** Copy the look's own assets (fonts, images) into the reel. */
function copyLookAssets(lookDir, comp) {
  const from = join(lookDir, "assets");
  const to = join(comp, "assets", "look");
  rmSync(to, { recursive: true, force: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true, filter: (f) => !/\.(txt|md)$/i.test(f) });
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x) => String(round(x, 3));

/** Rough text width in px; the checker measures the real boxes afterwards. */
function textWidth(text, size, charWidth) {
  return text.length * size * charWidth;
}

/** The camera: alternate framing at each cut to hide the jump, slow push-ins, punch-ins on beats. */
export function cameraPieces(edl, look, punches) {
  const m = look.motion;
  const pieces = [];
  edl.segments.forEach((seg, k) => {
    const base = k % 2 ? m.cut_zoom : 1;
    const end = base * (1 + m.push_in);
    const t0 = seg.out_start;
    const t1 = seg.out_end;
    const value = (t) => base + (end - base) * ((t - t0) / Math.max(0.001, t1 - t0));
    const inSeg = punches.filter((p) => p.t >= t0 && p.t < t1 - 0.3).sort((a, b) => a.t - b.t);
    let t = t0;
    for (const p of inSeg) {
      const a = Math.max(t, p.t - 0.05);
      const peakEnd = Math.min(t1, a + m.punch_in_s + Math.max(0.2, p.hold ?? 0.5));
      const back = Math.min(t1, peakEnd + m.punch_out_s);
      if (a - t > 0.01) pieces.push({ t0: t, t1: a, s0: value(t), s1: value(a), ease: "none" });
      const peak = value(a) * m.punch_scale;
      pieces.push({ t0: a, t1: Math.min(t1, a + m.punch_in_s), s0: value(a), s1: peak, ease: m.punch_ease || "power2.out" });
      if (peakEnd > a + m.punch_in_s) pieces.push({ t0: a + m.punch_in_s, t1: peakEnd, s0: peak, s1: peak, ease: "none" });
      if (back > peakEnd) pieces.push({ t0: peakEnd, t1: back, s0: peak, s1: value(back), ease: m.punch_back_ease || "power2.inOut" });
      t = back;
    }
    if (t1 - t > 0.001) pieces.push({ t0: t, t1, s0: value(t), s1: value(t1), ease: "none" });
  });
  return pieces.map((p) => ({ ...p, t0: round(p.t0, 4), t1: round(p.t1, 4), s0: round(p.s0, 4), s1: round(p.s1, 4) }));
}

/**
 * The look's own zoom beats: looks with a fast pace punch in on highlighted words (then on strong
 * words) at least `every` seconds apart, on top of the zooms the plan asks for.
 */
export function beatZooms(groups, emphasis, planned, every, { start = 0, duration = Infinity } = {}) {
  if (!every) return [];
  const taken = [...planned];
  const out = [];
  const far = (t) => taken.every((p) => Math.abs(p - t) >= every);
  const words = groups.flatMap((g) => g.words).filter((w) => w.start >= start && w.start < duration - 1);
  const ranked = [...words.filter((w) => emphasis.has(w.id)), ...words.filter((w) => !emphasis.has(w.id) && w.display.replace(/\W/g, "").length >= 6)];
  for (const w of ranked) {
    if (!far(w.start)) continue;
    taken.push(w.start);
    out.push({ t: w.start, hold: Math.min(1.0, w.end - w.start + 0.3), beat: true });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Find a spot for a text block: as near as possible to its preferred slots (in order), clear of
 * the face (with margin, after zoom) and of other text on screen at the same time. Tries each
 * size in `scales` centred first; when no centred spot is clear at any size, slides the block
 * sideways within the safe area (two people in shot, or a face off to one side); then takes the
 * free centred spot covering the least of the face.
 * `size(scale)` returns the block's size and whether it is an estimate (`exact: false`) or was
 * measured by the checker; estimates keep `pad` px of extra room on every side.
 */
export function place({ prefs, start, end, size, zones, safe, occupied, override = {}, scales = [1], pad = 10, slide = true }) {
  const order = override.zone ? [override.zone, ...prefs.filter((z) => z !== override.zone)] : prefs;
  const sizes = override.scale ? [override.scale] : scales;
  // Extra room asked for by the checker is a preference: with no space for it, ask for less.
  const rooms = [];
  for (let r = override.clearance || 0; r > 0; r -= 12) rooms.push(r);
  rooms.push(0);
  const options = [];
  const live = occupied.filter((o) => o.start < end && start < o.end);
  const search = (sideways) => {
    for (const scale of sizes) for (const room of rooms) {
      const { width, height, exact } = size(scale);
      const p = (exact ? 2 : pad) + room;
      let best = null;
      for (const [rank, name] of order.entries()) {
        const zone = zoneRect(name, safe);
        const w = Math.min(zone.w, width);
        const h = Math.min(safe.y1 - safe.y0, height);
        const centre = zone.x + (zone.w - w) / 2;
        // Sideways steps, nearest first, keeping the whole block (and its room) in the safe area.
        const xs = [];
        if (sideways) {
          for (let dx = 24; ; dx += 24) {
            const l = centre - dx >= safe.x0 + p - 1e-6;
            const r = centre + dx + w <= safe.x1 - p + 1e-6;
            if (!l && !r) break;
            if (l) xs.push([centre - dx, dx]);
            if (r) xs.push([centre + dx, dx]);
          }
        } else xs.push([centre, 0]);
        const anchor = Math.min(Math.max(zone.y + (zone.h - h) / 2, safe.y0), safe.y1 - h);
        for (let d = 0; d <= safe.y1 - safe.y0; d += 8) {
          for (const y of d ? [anchor + d, anchor - d] : [anchor]) {
            if (y < safe.y0 - 1e-6 || y + h > safe.y1 + 1e-6) continue;
            // Staying in a preferred slot beats moving far; a later slot costs a little more.
            const inZone = y >= zone.y - 1e-6 && y + h <= zone.y + zone.h + 1e-6;
            for (const [x, dx] of xs) {
              const cost = d + dx + rank * 60 + (inZone ? 0 : 140);
              if (best && cost >= best.cost) continue;
              const box = { x, y, w, h };
              const padded = { x: x - p, y: y - p, w: w + 2 * p, h: h + 2 * p };
              const busy = live.some((o) => intersects(o.box, padded));
              const overlap = worstFaceOverlap(zones, padded).area;
              if (!busy && overlap === 0) best = { zone, box, cost, scale };
              else if (!sideways && d === 0 && room === 0) options.push({ zone, box, busy, overlap, rank, scale });
            }
          }
        }
      }
      if (best) return { zone: best.zone, box: best.box, clear: true, scale: best.scale };
    }
    return null;
  };
  const found = search(false) || (slide ? search(true) : null);
  if (found) return found;
  const free = options.filter((o) => !o.busy).sort((a, b) => a.overlap - b.overlap || a.rank - b.rank);
  const pick = free[0] || options[0];
  return { zone: pick.zone, box: pick.box, clear: false, scale: pick.scale };
}

/** A size function that prefers what the checker measured for this block last time. */
function sized(estimate, measured, text, backed = false) {
  return (scale) => {
    if (measured && measured.text === text && measured.w > 0 && !!measured.backed === backed) {
      const k = scale / (measured.scale || 1);
      return { ...estimate(scale), width: measured.w * k, height: measured.h * k, exact: true };
    }
    return { ...estimate(scale), exact: false };
  };
}

export function cssVars(look, capSize) {
  const t = look.type;
  return `--rs-text:${look.palette.text};--rs-ink:${look.palette.ink};--rs-highlight:${look.palette.highlight};--rs-accent:${look.palette.accent};--rs-shadow:${look.palette.shadow};--rs-bar:${look.palette.caption_bar || "transparent"};--rs-card:${look.palette.card || look.palette.highlight};--rs-backing:${look.palette.backing || "rgba(0, 0, 0, 0.6)"};--rs-display:'${familyFor(look, "display")}';--rs-body:'${familyFor(look, "body")}';--rs-label:'${familyFor(look, "label")}';--rs-cap-size:${capSize}px;--rs-title-size:${t.title_size}px;--rs-tracking:${t.tracking || "0"};`;
}

// ---- Caption entrances, keyed by look.captions.entrance ----------------------------------
// Each word's animation must finish inside its caption's window: a fast caption ends sooner
// than a full entrance would take, and the word must still read.
const fit = (g, at, want) => n(Math.max(0.04, Math.min(want, g.end - at - 0.02)));
const ENTRANCES = {
  "rise-words": (g, m, ease) =>
    g.words.map((w) => {
      const at = Math.max(g.start, w.start - 0.04);
      return `tl.fromTo("#${w.el}", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: ${fit(g, at, m.word_in_s)}, ease: "${ease}" }, ${n(at)});`;
    }),
  "pop-group": (g) => [`tl.fromTo("#${g.id}-line", { opacity: 0, scale: 0.86 }, { opacity: 1, scale: 1, duration: ${fit(g, g.start, 0.28)}, ease: "back.out(2.2)" }, ${n(g.start)});`],
  typewriter: (g) =>
    g.words.map((w) => {
      const at = Math.max(g.start, w.start - 0.02);
      return `tl.fromTo("#${w.el}", { opacity: 0 }, { opacity: 1, duration: ${fit(g, at, 0.05)}, ease: "none" }, ${n(at)});`;
    }),
  "punch-words": (g) =>
    g.words.map((w) => {
      const at = Math.max(g.start, w.start - 0.03);
      return `tl.fromTo("#${w.el}", { opacity: 0, scale: 1.35 }, { opacity: 1, scale: 1, duration: ${fit(g, at, 0.18)}, ease: "power3.out" }, ${n(at)});`;
    }),
};

// ---- Highlighted words, keyed by look.captions.emphasis_motion ---------------------------------
// The look's CSS draws the finished state; these bring it in as the word is said.
export function emphasisMotion(g, kind) {
  if (!kind) return [];
  return g.words.filter((w) => w.em).flatMap((w) => {
    const at = Math.max(g.start, w.start - 0.02);
    if (kind === "swipe") return [`tl.fromTo("#${w.el}-sw", { scaleX: 0 }, { scaleX: 1, duration: ${fit(g, at, 0.22)}, ease: "power3.out" }, ${n(at)});`];
    if (kind === "pop") {
      const up = Math.min(0.14, Math.max(0.04, (g.end - at - 0.04) / 2));
      return [
        `tl.fromTo("#${w.el}", { scale: 1 }, { scale: 1.14, duration: ${n(up)}, ease: "power2.out", immediateRender: false }, ${n(at)});`,
        `tl.fromTo("#${w.el}", { scale: 1.14 }, { scale: 1, duration: ${n(up)}, ease: "power2.in", immediateRender: false }, ${n(at + up)});`,
      ];
    }
    return [];
  });
}

// ---- Title entrances, keyed by look.motion.title_entrance -----------------------------------
export function titleMotion(id, kind, start, end, mo) {
  const span = end - start;
  const fadeIn = Math.min(mo.title_in_s, span * 0.3);
  const fadeOut = Math.min(mo.title_out_s, span * 0.25);
  const sel = `#${id}-in`;
  const out = `tl.fromTo("${sel}", { opacity: 1 }, { opacity: 0, duration: ${n(fadeOut)}, ease: "${mo.ease_out}", immediateRender: false }, ${n(end - fadeOut)});`;
  switch (kind) {
    case "pop":
      return [`tl.fromTo("${sel}", { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: ${n(fadeIn)}, ease: "back.out(2)" }, ${n(start)});`, out];
    case "slam":
      return [
        `tl.fromTo("${sel}", { opacity: 0, scale: 1.45 }, { opacity: 1, scale: 1, duration: ${n(Math.min(fadeIn, 0.22))}, ease: "power4.out" }, ${n(start)});`,
        out,
      ];
    case "wipe":
      return [
        `tl.fromTo("${sel}", { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: ${n(fadeIn)}, ease: "steps(${Math.max(4, Math.round(fadeIn * 30))})" }, ${n(start)});`,
        // Once typed on, nothing is clipped: the title is as visible as any other.
        `tl.set("${sel}", { clipPath: "none" }, ${n(start + fadeIn + 0.01)});`,
        out,
      ];
    default:
      return [
        `tl.fromTo("${sel}", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: ${n(fadeIn)}, ease: "${mo.ease_in}" }, ${n(start)});`,
        `tl.fromTo("${sel}", { opacity: 1, y: 0 }, { opacity: 0, y: -10, duration: ${n(fadeOut)}, ease: "${mo.ease_out}", immediateRender: false }, ${n(end - fadeOut)});`,
      ];
  }
}

export async function compose(projectDir) {
  const project = Project.open(projectDir);
  for (const f of ["edl.json", "look.json", "plan.json", "transcript.json"]) {
    if (!existsSync(project.file(f))) throw new UserError("Some earlier steps for this reel haven't run yet.", { code: "missing_inputs", hint: f });
  }
  const look = readJson(project.file("look.json"));
  const plan = readJson(project.file("plan.json"));
  const edl = readJson(project.file("edl.json"));
  // What the checker learned last time, if it was about this same look, plan and cut.
  const basis = createHash("sha1").update(JSON.stringify([look, plan, edl.segments])).digest("hex").slice(0, 16);
  const fixesIn = readJson(project.file("qa", "fixes.json"), {});
  const fixes = fixesIn.basis === basis ? fixesIn : { basis, elements: {} };
  const measuredIn = readJson(project.file("qa", "measured.json"), {});
  const measured = measuredIn.basis === basis ? measuredIn.items || {} : {};
  const facesRaw = readJson(project.file("work", "faces.json"), { boxes: [] });
  const engine = loadConfig("engine");
  const map = new TimeMap(edl.segments);
  const D = round(edl.duration, 3);
  const safe = safeRect(project.meta.safe_profile, look.safe_zone);
  const margin = engine.qa.face_margin;

  const comp = project.file("comp");
  rmSync(join(comp, "compositions"), { recursive: true, force: true });
  ensureDir(join(comp, "compositions"));
  ensureDir(join(comp, "assets", "sfx"));

  // Footage: link the edited working copy into the composition's assets.
  const footage = join(comp, "assets", "edit.mp4");
  rmSync(footage, { force: true });
  try {
    linkSync(project.meta.edit.path, footage);
  } catch {
    copyFileSync(project.meta.edit.path, footage);
  }

  // Words on the output clock, with spelling fixes and the look's case.
  const words = edl.words.map((w) => {
    const text = plan.caption_fixes?.[w.id] ?? w.text;
    return { ...w, text, display: displayText(text, look) };
  }).filter((w) => w.display);

  // Text stays clear of every face in shot; the camera centres on the speaker's.
  const faces = facesOnOutput({ boxes: [...(facesRaw.boxes || []), ...(facesRaw.others || [])] }, map);
  const typical = medianFace(facesOnOutput(facesRaw, map));
  const origin = typical ? { x: typical.x + typical.w / 2, y: typical.y + typical.h / 2 } : { x: W / 2, y: H * 0.35 };
  const kept = new Map(words.map((w) => [w.id, w]));

  // Caption groups and highlighted words (the camera's beat zooms follow them).
  const cap = look.captions;
  const groupsRaw = groupWords(words, { min: cap.words_per_group.min, max: cap.words_per_group.max, maxChars: cap.max_chars });
  const groups = timeGroups(groupsRaw, { leadIn: cap.lead_in, hold: cap.hold, duration: D });
  const contentIds = new Set(contentWords(words).map((w) => w.id));
  const emphasis = pickEmphasis(groups, cap.emphasis_rule, plan.highlights, (w) => contentIds.has(w.id));

  // Effects asked for in the plan. An opening or closing one takes the place of the look's own.
  const wanted = (plan.effects || []).map((entry, i) => ({ entry, e: loadEffect(entry.id), id: `fx-${i}` })).filter((x) => x.e);
  const hookFx = wanted.find((x) => x.e.role === "hook");
  const endFx = wanted.find((x) => x.e.role === "end");

  // Camera: the plan's zooms, then the look's own beats.
  const punches = (plan.zooms || []).map((z) => kept.get(z.at)).filter(Boolean).map((w) => ({ t: w.start, hold: Math.min(1.2, w.end - w.start + 0.4) }));
  const hookEnd = hookEndOf(plan, look);
  punches.push(...beatZooms(groups, emphasis, punches.map((p) => p.t), look.pacing?.beat_zoom_every_s, { start: hookEnd, duration: D }));
  punches.sort((a, b) => a.t - b.t);
  const pieces = cameraPieces(edl, look, punches);
  const zonesFor = (a, b) => faceZones(faces, pieces, origin, margin, a, b, { canvas: { width: W, height: H }, fallback: typical });
  // A close-up: the face (before the margin) is most of the frame's width, leaving no room for text.
  // A close-up: the face fills most of the width, or close to half the height (a face that
  // runs off the edge of the frame is narrow but still tall).
  const closeUpIn = (a, b) => facesInWindow(faces, a, b).some((f) => f.w >= W * 0.7 || f.h >= H * 0.4);

  // Titles first (they claim their slot), then captions fill around them.
  const occupied = [];
  const titles = [];
  const t = look.type;
  const dispW = t.char_width?.display ?? 0.45;
  const capW = t.char_width?.body ?? 0.55;

  // Captions first: they carry the words, so they get the steadiest spot.
  const zoneW = zoneRect(cap.zones[0], safe).w;
  // When many captions need a backing (a bright set), all get one, so the style holds steady.
  const backedShare = groups.filter((_, gi) => fixes.elements[`cap-${gi}`]?.backing).length / Math.max(1, groups.length);
  const allBacked = backedShare >= 0.3;
  // Looks whose captions sit on their own pill or bar: always readable, and the surface's padding
  // is part of every caption's size.
  const surface = cap.surface || null;
  const captionRecords = groups.map((g, gi) => {
    const id = `cap-${gi}`;
    const fix = fixes.elements[id] || {};
    // A caption between two backed ones gets one too, so the backing doesn't blink off.
    const wants = (k) => !!fixes.elements[`cap-${k}`]?.backing;
    const between = gi > 0 && gi < groups.length - 1 && wants(gi - 1) && wants(gi + 1)
      && g.start - groups[gi - 1].end < 0.6 && groups[gi + 1].start - g.end < 0.6;
    const backed = !!surface || allBacked || !!fix.backing || between;
    const text = g.words.map((w) => w.display).join(" ");
    // A backing adds its padding (see the look's .rs-backed rules) around the text.
    const bpad = surface ? { w: surface.pad_w ?? 44, h: surface.pad_h ?? 14 } : backed ? { w: 44, h: 14 } : { w: 0, h: 0 };
    const measureAt = (scale) => {
      let size = Math.round(t.caption_size * scale);
      const est = (sz) => textWidth(text, sz, capW) + g.words.length * sz * 0.24;
      let lines = 1;
      if (est(size) > zoneW) {
        size = Math.max(t.caption_min_size, Math.floor((size * zoneW) / est(size)));
        if (est(size) > zoneW) lines = 2;
      }
      return { size, lines, width: Math.min(zoneW, est(size) + bpad.w), height: lines * size * 1.25 + 16 + bpad.h };
    };
    const zones = zonesFor(g.start, g.end);
    const spot = place({ prefs: cap.zones, start: g.start, end: g.end, size: sized(measureAt, measured[id], text, backed), scales: [1, 0.9], zones, safe, occupied, override: fix });
    const m = measureAt(spot.scale);
    // Nowhere clear because the face fills the frame: the caption steps aside on screen for
    // that moment (it is still heard, and still in the subtitles) rather than cover the face.
    const hidden = !spot.clear && closeUpIn(g.start, g.end);
    if (!hidden) occupied.push({ start: g.start, end: g.end, box: spot.box, id });
    return {
      id,
      start: g.start,
      end: g.end,
      size: m.size,
      lines: m.lines,
      scale: spot.scale,
      zone: spot.zone.name,
      box: spot.box,
      clear: spot.clear,
      backed,
      ...(hidden ? { hidden, yields_to: "close-up" } : {}),
      words: g.words.map((w, wi) => ({ id: w.id, el: `${id}-w${wi}`, text: w.display, start: w.start, end: w.end, em: emphasis.has(w.id) })),
    };
  });

  // Then titles, as near their preferred slot as the face and captions allow; smaller if needed.
  const titleScales = [1, 0.85, 0.72];
  // A title shown for less than this would be gone before it could be read.
  const TITLE_MIN_S = 1.0;
  const addTitle = (rec0, prefs, sizeAt, { captionsYield = false, small = false } = {}) => {
    const fix = fixes.elements[rec0.id] || {};
    // Only bare text can be given a backing; cards and pills already have one.
    const backed = (rec0.kind === "section" && (!!fix.backing || !!look.titles.section.surface)) || (!!rec0.bare && !!fix.backing);
    const est = backed ? (sc) => { const e = sizeAt(sc); return { ...e, width: Math.min(zoneW, e.width + 56 * sc), height: e.height + 36 * sc }; } : sizeAt;
    const size = sized(est, measured[rec0.id], rec0.text, backed);
    const during = (end) => (o) => o.id.startsWith("cap-") && o.start < end && rec0.start < o.end;
    const at = (end, yieldCaps, scales = titleScales) => place({
      prefs, start: rec0.start, end, size, scales, zones: zonesFor(rec0.start, end), safe, override: fix,
      occupied: yieldCaps ? occupied.filter((o) => !during(end)(o)) : occupied,
    });
    // Its full time and full size first; for the opening line, then full size with the captions
    // under it stepping aside (it is the first thing people read, so it should not shrink to
    // make room for them); then smaller; then ending sooner, for a close-up that cuts in while it
    // is up.
    const ends = [rec0.end];
    for (let e = round(rec0.end - 0.05, 3); e - rec0.start >= TITLE_MIN_S - 1e-6; e = round(e - 0.05, 3)) ends.push(e);
    let found = null;
    // An effect in the middle of the reel gets smaller before any caption makes way for it.
    const tries = small ? [[false, titleScales], [true, titleScales]] : captionsYield && !fix.scale ? [[false, [1]], [true, [1]], [false, titleScales], [true, titleScales]] : [[false, titleScales], ...(captionsYield ? [[true, titleScales]] : [])];
    search: for (const end of ends) {
      for (const [yieldCaps, scales] of tries) {
        const spot = at(end, yieldCaps, scales);
        if (spot.clear) {
          found = { spot, end, yieldCaps };
          break search;
        }
      }
    }
    if (!found) {
      // Nowhere clear even briefly (the face fills the frame): leave it off screen. Its words are
      // still spoken and captioned, and Claude says so.
      titles.push({ ...rec0, hidden: true, yields_to: "close-up", clear: false, backed });
      return;
    }
    const { spot, end, yieldCaps } = found;
    const rec = { ...rec0, end, ...(end < rec0.end ? { shortened_from: rec0.end } : {}) };
    if (yieldCaps) {
      // The captions under it step aside while it is up. They are still heard, and still in the
      // subtitles file.
      const room = { x: spot.box.x - 12, y: spot.box.y - 12, w: spot.box.w + 24, h: spot.box.h + 24 };
      for (const o of occupied.filter((x) => during(end)(x) && intersects(x.box, room))) {
        const g = captionRecords.find((c) => c.id === o.id);
        if (g.end - end >= 0.5) {
          g.speech_start = g.start;
          g.start = o.start = round(end, 3);
        } else {
          g.hidden = true;
          occupied.splice(occupied.indexOf(o), 1);
        }
        g.yields_to = rec.id;
      }
    }
    titles.push({ ...rec, zone: spot.zone.name, box: spot.box, clear: true, scale: spot.scale, backed });
    occupied.push({ start: rec.start, end: rec.end, box: spot.box, id: rec.id });
  };
  const hookCfg = look.titles.hook;
  if (plan.hook?.show && plan.hook.text) {
    const start = hookCfg.start ?? 0.15;
    const text = hookFx?.entry.text || plan.hook.text;
    const e = hookFx?.e;
    if (e) addTitle({ id: hookFx.id, kind: "hook", effect: e.id, bare: !!e.bare, text, label: hookFx.entry.label || "", start, end: Math.min(D - 0.5, start + (hookFx.entry.seconds ?? Math.max(e.seconds, hookCfg.duration))) }, e.zones || hookCfg.zones, effectSize(e, text, look, zoneW), { captionsYield: true });
    else addTitle({ id: "ttl-hook", kind: "hook", text, start, end: Math.min(D - 0.5, start + hookCfg.duration) }, hookCfg.zones, (sc) => {
      const font = t.title_size * sc;
      const inner = zoneW - 92 * sc;
      const lines = Math.max(1, Math.ceil(textWidth(text, font, dispW) / inner));
      return { width: Math.min(zoneW, textWidth(text, font, dispW) / lines + 92 * sc), height: lines * font * 1.08 + 66 * sc };
    }, { captionsYield: true });
  }
  for (const [i, s] of (plan.titles || []).entries()) {
    const w = kept.get(s.at);
    if (!w) continue;
    const start = Math.max(0.1, w.start - 0.1);
    addTitle({ id: `ttl-sec-${i}`, kind: "section", text: s.text, label: s.label || "", start, end: Math.min(D - 0.3, start + look.titles.section.duration) }, look.titles.section.zones, (sc) => {
      const font = t.title_size * 0.9 * sc;
      const lines = Math.max(1, Math.ceil(textWidth(s.text, font, dispW) / zoneW));
      return { width: Math.min(zoneW, textWidth(s.text, font, dispW) / lines + 40), height: lines * font * 1.1 + (s.label ? 44 * sc : 0) };
    });
  }
  for (const { entry, e, id } of wanted) {
    if (e.role === "hook" || e.role === "end" || FULL_FRAME.has(e.role)) continue;
    const w = kept.get(entry.at);
    if (!w) continue;
    const start = Math.max(0.1, w.start - 0.1);
    const end = Math.min(D - 0.1, start + (entry.seconds ?? e.seconds));
    if (end - start < 0.8) continue;
    addTitle({ id, kind: "effect", effect: e.id, bare: !!e.bare, text: entry.text, label: entry.label || "", start, end }, e.zones || look.titles.section.zones, effectSize(e, entry.text, look, zoneW), { captionsYield: true, small: true });
  }
  if (endFx && (endFx.entry.text || plan.end_card?.text)) {
    const e = endFx.e;
    const text = endFx.entry.text || plan.end_card.text;
    addTitle({ id: endFx.id, kind: "end", effect: e.id, bare: !!e.bare, text, label: endFx.entry.label || "", start: Math.max(0.5, D - (endFx.entry.seconds ?? Math.max(e.seconds, look.titles.end.duration))), end: D - 0.02 }, e.zones || look.titles.end.zones, effectSize(e, text, look, zoneW), { captionsYield: true, small: true });
  } else if (plan.end_card?.show && plan.end_card.text) {
    const start = Math.max(0.5, D - look.titles.end.duration);
    addTitle({ id: "ttl-end", kind: "end", text: plan.end_card.text, start, end: D - 0.02 }, look.titles.end.zones, (sc) => ({
      width: Math.min(zoneW, textWidth(plan.end_card.text, 46 * sc, dispW) + 80 * sc),
      height: 96 * sc,
    }));
  }

  // ---- Sound -----------------------------------------------------------------------------
  const cues = [];
  const sx = look.sound.sfx || {};
  const shownTitles = titles.filter((x) => !x.hidden);
  // Effects over the whole picture need no spot; they sit under the captions and titles.
  const frames = wanted.filter((x) => FULL_FRAME.has(x.e.role)).map(({ entry, e, id }) => {
    const w = entry.at ? kept.get(entry.at) : null;
    if (entry.at && !w) return null;
    const lead = e.role === "transition" ? (e.seconds || 0.5) / 2 : 0;
    const start = Math.max(0, (w ? w.start : 0) - lead);
    const end = Math.min(D, start + (entry.seconds ?? e.seconds ?? D));
    return end - start > 0.1 ? { id, effect: e.id, role: e.role, start: round(start, 3), end: round(end, 3) } : null;
  }).filter(Boolean);
  for (const ttl of shownTitles) {
    const name = ttl.kind === "hook" ? sx.hook : ttl.kind === "end" ? sx.end : sx.title;
    if (name) cues.push({ sound: name, t: ttl.start, why: ttl.id });
  }
  // A look with no title sounds stays quiet through its transitions too.
  if (sx.title || sx.cut) for (const f of frames) if (f.role === "transition") cues.push({ sound: loadEffect(f.effect).sound || "whoosh", t: f.start, why: f.id });
  const shown = captionRecords.filter((g) => !g.hidden);
  if (sx.emphasis) for (const g of shown) for (const w of g.words) if (w.em && w.start >= g.start) cues.push({ sound: sx.emphasis, t: w.start, why: w.id });
  if (sx.cut) {
    let last = -Infinity;
    for (const c of map.cutPoints()) if (c - last >= 1.2) cues.push({ sound: sx.cut, t: Math.max(0, c - 0.05), why: "cut" }), (last = c);
  }
  for (const s of plan.sfx || []) {
    const w = kept.get(s.at);
    if (w) cues.push({ sound: s.sound, t: w.start, why: s.at });
  }
  cues.sort((a, b) => a.t - b.t);
  const audioTags = [];
  const lanesEnd = [];
  for (const [i, c] of cues.entries()) {
    const f = await sfxFile(c.sound);
    const dest = join(comp, "assets", "sfx", `${c.sound}.wav`);
    if (!existsSync(dest)) copyFileSync(f.path, dest);
    const start = Math.min(c.t, D - 0.05);
    const dur = Math.min(f.duration, D - start);
    let lane = lanesEnd.findIndex((e) => e <= start);
    if (lane < 0) lane = lanesEnd.push(0) - 1;
    lanesEnd[lane] = start + dur;
    audioTags.push(`    <audio id="sfx-${i}" src="assets/sfx/${c.sound}.wav" data-start="${n(start)}" data-duration="${n(dur)}" data-track-index="${3 + lane}" data-volume="${look.sound.sfx_volume}"></audio>`);
  }
  if (plan.music && look.sound.music) {
    await musicFile(look.sound.music, D, join(comp, "assets", "music.wav"), { fade: look.sound.music_fade_s });
    audioTags.push(`    <audio id="music" src="assets/music.wav" data-start="0" data-duration="${n(D)}" data-track-index="${3 + Math.max(1, lanesEnd.length)}" data-volume="${look.sound.music_volume}"></audio>`);
  }

  const band = zoneRect("lower", safe);
  // ---- index.html --------------------------------------------------------------------------
  const gsapSrc = localGsap(comp);
  const lookDir = project.meta.look_source && existsSync(project.meta.look_source) ? project.meta.look_source : loadLook(look.meta.id).dir;
  copyLookAssets(lookDir, comp);
  rmSync(join(comp, "assets", "fonts"), { recursive: true, force: true });
  copyFonts(look, lookDir, join(comp, "assets", "fonts"));
  const camera = pieces.map((p) => `      tl.fromTo("#camera", { scale: ${p.s0} }, { scale: ${p.s1}, duration: ${n(p.t1 - p.t0)}, ease: "${p.ease}", immediateRender: false }, ${n(p.t0)});`);
  const fxTitles = shownTitles.filter((x) => x.effect);
  // Effects can overlap in time, so each has a track of its own, above the sound's.
  const fxHost = (f) => `      <div id="${f.id}" data-composition-id="${f.id}" data-composition-src="compositions/${f.id}.html" data-start="${n(f.start)}" data-duration="${n(f.end - f.start)}" data-track-index="${40 + Number(f.id.slice(3))}" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`;
  const vars = cssVars(look, t.caption_size);
  for (const f of [...frames, ...fxTitles]) {
    const box = f.box ? { left: round(band.x + (f.box.x + f.box.w / 2 - (band.x + band.w / 2)), 1), width: band.w, y: round(f.box.y, 1), h: round(f.box.h, 1) } : null;
    writeText(join(comp, "compositions", `${f.id}.html`), effectFile(loadEffect(f.effect), { compId: f.id, text: f.text, label: f.label, look, vars, seconds: round(f.end - f.start, 3), box, scale: f.scale ?? 1, backed: !!f.backed, width: W, height: H }));
  }
  const index = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${esc(project.meta.slug)}</title>
    <link rel="icon" href="data:," />
    <script src="${gsapSrc}"></script>
    <style>
${indent(fontFaces(look, "assets/fonts", lookDir), 6)}
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
      #frame { position: absolute; inset: 0; overflow: hidden; }
      #camera { position: absolute; inset: 0; transform-origin: ${n(origin.x)}px ${n(origin.y)}px; }
      #footage { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; object-fit: cover; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${n(D)}" data-width="${W}" data-height="${H}">
      <div id="frame">
        <div id="camera">
          <video id="footage" class="clip" src="assets/edit.mp4" data-start="0" data-duration="${n(D)}" data-track-index="0" data-has-audio="true" playsinline></video>
        </div>
      </div>
${frames.map((f) => fxHost(f)).join("\n")}
      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${n(D)}" data-track-index="1" data-track-kind="captions" data-width="${W}" data-height="${H}"></div>
      <div id="titles" data-composition-id="titles" data-composition-src="compositions/titles.html" data-start="0" data-duration="${n(D)}" data-track-index="2" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>
${fxTitles.map((f) => fxHost(f)).join("\n")}
${audioTags.join("\n")}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
${camera.join("\n")}
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
  writeText(join(comp, "index.html"), index);

  // ---- captions.html -----------------------------------------------------------------------
  const ease = look.motion.ease_in;
  const lookCss = readCss(project);
  // Text sits centred in a band the width of the slots; a block placed off-centre moves its band.
  const slid = (b) => {
    const dx = b.x + b.w / 2 - (band.x + band.w / 2);
    return Math.abs(dx) > 0.5 ? `left:${n(band.x + dx)}px;` : "";
  };
  const emMotion = cap.emphasis_motion || null;
  const wordHtml = (w) => (w.em && emMotion === "swipe" ? `<span id="${w.el}" class="rs-w rs-em"><span id="${w.el}-sw" class="rs-swipe"></span><span class="rs-wt">${esc(w.text)}</span></span>` : `<span id="${w.el}" class="rs-w${w.em ? " rs-em" : ""}">${esc(w.text)}</span>`);
  const capHtml = shown.map((g) => {
    const spans = g.words.map(wordHtml).join(" ");
    const s = `top:${n(g.box.y)}px;height:${n(g.box.h)}px;${slid(g.box)}--rs-cap-size:${g.size}px;`;
    return `    <div id="${g.id}" class="clip rs-cap${g.backed ? " rs-backed" : ""}" data-start="${n(g.start)}" data-duration="${n(g.end - g.start)}" data-track-index="0" style="${s}">\n      <div id="${g.id}-line" class="rs-cap-line">${spans}</div>\n    </div>`;
  });
  const entrance = ENTRANCES[cap.entrance] || ENTRANCES["rise-words"];
  const capJs = shown.flatMap((g) => [
    ...entrance(g, look.motion, ease),
    ...emphasisMotion(g, emMotion),
    `tl.fromTo("#${g.id}-line", { opacity: 1 }, { opacity: 0, duration: 0.12, ease: "power2.in", immediateRender: false }, ${n(g.end - 0.12)});`,
  ]);
  const captionsFile = `<template>
  <style>
    #root { position: absolute; inset: 0; pointer-events: none; ${cssVars(look, t.caption_size)} }
    .rs-cap { position: absolute; left: ${n(band.x)}px; width: ${n(band.w)}px; display: flex; align-items: center; justify-content: center; text-align: center; overflow: visible; }
    .rs-cap-line { max-width: ${n(band.w)}px; }
${indent(lookCss, 4)}
  </style>
  <div id="root" data-composition-id="captions" data-width="${W}" data-height="${H}">
${capHtml.join("\n")}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
${capJs.map((l) => `    ${l}`).join("\n")}
    window.__timelines["captions"] = tl;
  </script>
</template>
`;
  writeText(join(comp, "compositions", "captions.html"), captionsFile);

  // ---- titles.html -------------------------------------------------------------------------
  const mo = look.motion;
  const titleHtml = [];
  const titleJs = [];
  const ownTitles = shownTitles.filter((x) => !x.effect);
  for (const ttl of ownTitles) {
    const s = `top:${n(ttl.box.y)}px;height:${n(ttl.box.h)}px;${slid(ttl.box)}`;
    const sc = ttl.scale !== 1 ? ` style="zoom:${ttl.scale}"` : "";
    if (ttl.kind === "hook") {
      titleHtml.push(`    <div id="${ttl.id}" class="clip rs-title" data-start="${n(ttl.start)}" data-duration="${n(ttl.end - ttl.start)}" data-track-index="0" style="${s}">\n      <div id="${ttl.id}-in" class="rs-hook-card"${sc}><div class="rs-hook-text">${esc(ttl.text)}</div></div>\n    </div>`);
    } else if (ttl.kind === "section") {
      titleHtml.push(`    <div id="${ttl.id}" class="clip rs-title${ttl.backed ? " rs-backed" : ""}" data-start="${n(ttl.start)}" data-duration="${n(ttl.end - ttl.start)}" data-track-index="0" style="${s}">\n      <div id="${ttl.id}-in" class="rs-section-inner"${sc}>${ttl.label ? `<div class="rs-section-label">${esc(ttl.label)}</div>` : ""}<div class="rs-section-text">${esc(ttl.text)}</div></div>\n    </div>`);
    } else {
      titleHtml.push(`    <div id="${ttl.id}" class="clip rs-title" data-start="${n(ttl.start)}" data-duration="${n(ttl.end - ttl.start)}" data-track-index="0" style="${s}">\n      <div id="${ttl.id}-in" class="rs-end-pill"${sc}>${esc(ttl.text)}</div>\n    </div>`);
    }
    // A title cut short keeps most of its time fully on screen: its fades shrink to fit.
    titleJs.push(...titleMotion(ttl.id, (look.titles[ttl.kind] || {}).entrance || mo.title_entrance, ttl.start, ttl.end, mo));
  }
  const titlesFile = `<template>
  <style>
    #root { position: absolute; inset: 0; pointer-events: none; ${cssVars(look, t.caption_size)} }
    .rs-title { position: absolute; left: ${n(band.x)}px; width: ${n(band.w)}px; display: flex; align-items: center; justify-content: center; text-align: center; overflow: visible; }
${indent(lookCss, 4)}
  </style>
  <div id="root" data-composition-id="titles" data-width="${W}" data-height="${H}"${ownTitles.length ? "" : " data-no-timeline"}>
${titleHtml.join("\n")}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
${titleJs.map((l) => `    ${l}`).join("\n")}
    window.__timelines["titles"] = tl;
  </script>
</template>
`;
  writeText(join(comp, "compositions", "titles.html"), titlesFile);

  // The layout record the checker verifies against.
  const reel = {
    basis,
    duration: D,
    width: W,
    height: H,
    safe,
    face_margin: margin,
    origin,
    camera: pieces,
    faces,
    // Where to assume the face is when none was found near a moment; the checker uses the same.
    typical_face: typical,
    titles,
    overlays: frames,
    captions: captionRecords.map(({ id, start, end, size, lines, scale, zone, box, clear, backed, hidden, speech_start, yields_to, words: ws }) => ({ id, start, end, size, lines, scale, zone, box, clear, backed, ...(hidden ? { hidden } : {}), ...(speech_start !== undefined ? { speech_start } : {}), ...(yields_to ? { yields_to } : {}), text: ws.map((w) => w.text).join(" "), words: ws.map((w) => ({ id: w.id, text: w.text, start: w.start, end: w.end, em: w.em })) })),
    cues,
    look: look.meta.id,
    max_words: cap.words_per_group.max,
    max_lines: cap.max_lines,
  };
  writeJson(join(comp, "reel.json"), reel);

  // Lint with the engine; errors stop here, warnings go to the log.
  const lint = await hf(["lint", "--json"], { cwd: comp, json: true, check: false });
  const errors = (lint.data?.findings || lint.data?.issues || []).filter((f) => (f.severity || f.level) === "error");
  project.update({ compose: { groups: captionRecords.length, titles: titles.length, cues: cues.length, lint_errors: errors.length } });
  if (lint.code !== 0 && errors.length) {
    writeJson(project.file("qa", "lint.json"), lint.data);
    throw new UserError("The reel's layout didn't pass its own checks, so I stopped before making the video.", { code: "lint_failed", hint: errors.map((e) => e.code || e.rule || e.message).slice(0, 5).join(", ") });
  }
  project.invalidateFrom("qa");
  project.markStage("compose");
  return {
    comp,
    duration: D,
    caption_groups: captionRecords.length,
    emphasised: [...emphasis].length,
    titles: titles.map((x) => ({ id: x.id, zone: x.zone, clear: x.clear })),
    backed: [...titles, ...captionRecords].filter((x) => x.backed).map((x) => x.id),
    not_clear: [...titles, ...shown].filter((x) => !x.clear).map((x) => x.id),
    yielded: captionRecords.filter((x) => x.yields_to).map((x) => x.id),
    effects: [...fxTitles, ...frames].map((x) => ({ id: x.effect, start: round(x.start, 2), end: round(x.end, 2) })),
    effects_left_off: titles.filter((x) => x.effect && x.hidden).map((x) => x.effect),
    sounds: cues.length,
    lint: lint.data ? { ok: lint.data.ok, errors: errors.length } : null,
  };
}

/** The reel's own copy of the look's CSS; it must not be able to close the <style> block. */
function readCss(project) {
  const f = project.file("look.css");
  return existsSync(f) ? readFileSync(f, "utf8").replace(/<\/style/gi, "") : "";
}

function indent(text, spaces) {
  const pad = " ".repeat(spaces);
  return text.split("\n").map((l) => (l ? pad + l : l)).join("\n");
}
