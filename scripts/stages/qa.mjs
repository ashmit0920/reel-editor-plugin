// Stage 8, QA: measure every caption and title as actually laid out by the engine, then check
// each against the safe area and the face at every half-second it is on screen. Problems are
// fixed (re-placed with the measured size and more room, then smaller) and re-checked, up to 3 times.
import { cpus } from "node:os";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { effectBlock, effectVars } from "../lib/effects.mjs";
import { hf } from "../lib/hf.mjs";
import { contrastRatio, hexLum, loadFrames, regionLum } from "../lib/contrast.mjs";
import { faceZones, inside, medianFace, overlapArea, scaleAt, worstFaceOverlap } from "../lib/layout.mjs";
import { Project } from "../lib/project.mjs";
import { TimeMap } from "../lib/timemap.mjs";
import { ensureDir, loadConfig, log, readJson, round, writeJson } from "../lib/util.mjs";
import { compose } from "./compose.mjs";

const TITLE_SELECTORS = {
  hook: ["div.rs-hook-text", "div.rs-hook-card"],
  section: ["div.rs-section-text", "div.rs-section-label", "div.rs-section-inner"],
  end: ["div.rs-end-pill"],
};
// Card-style titles draw a background beyond their text; count it as covered area.
const CARD_PAD = { hook: { x: 46, y: 32 }, end: { x: 0, y: 0 }, section: { x: 0, y: 0 } };

/** The moment an element has fully arrived on screen. */
function settledAt(el, look) {
  const span = el.end - el.start;
  if (el.words) {
    const last = Math.max(...el.words.map((w) => w.start));
    return round(Math.min(el.end - 0.05, Math.max(el.start + Math.min(0.35, span / 2), last + (look?.motion?.word_in_s ?? 0.3))), 3);
  }
  // Effects bring their parts in one after another; by three quarters through, all are there.
  if (el.effect) return round(el.start + span * 0.75, 3);
  return round(Math.min(el.end - 0.1, el.start + Math.min(0.9, span / 2)), 3);
}

/** Snapshot `times` across parallel workers; returns the frames of every elements.json. */
async function measure(comp, times, outDir) {
  const workers = Math.max(1, Math.min(4, cpus().length));
  const chunks = Array.from({ length: workers }, () => []);
  times.forEach((t, i) => chunks[i % workers].push(t));
  const runs = chunks
    .filter((c) => c.length)
    .map(async (chunk, k) => {
      const dir = ensureDir(join(outDir, `w${k}`));
      const res = await hf(["snapshot", "--at", chunk.join(","), "--no-end", "-o", dir, "--elements", join(dir, "elements.json"), "--json"], { cwd: comp, check: false, json: true });
      if (!existsSync(join(dir, "elements.json"))) throw new Error(`snapshot worker ${k} failed: ${res.stderr?.slice(-1500)}`);
      return readJson(join(dir, "elements.json")).frames || [];
    });
  return (await Promise.all(runs)).flat();
}

function toPx(box, frame) {
  const [x0, y0, x1, y1] = box;
  return { x: x0 * frame.width, y: y0 * frame.height, w: (x1 - x0) * frame.width, h: (y1 - y0) * frame.height };
}

function union(boxes) {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: round(x0, 1), y: round(y0, 1), w: round(x1 - x0, 1), h: round(y1 - y0, 1) };
}

/** Check one measured element against the safe area and the face over its whole window. */
export function checkElement(el, box, reel) {
  const problems = [];
  if (!box) return [{ kind: "missing", detail: "not visible when measured" }];
  if (!inside(box, reel.safe, 2)) problems.push({ kind: "safe_zone", detail: `box ${JSON.stringify(box)} leaves the safe area` });
  // With no face found near the moment, assume the typical face, as the composer did.
  const fallback = reel.typical_face ?? medianFace(reel.faces);
  const zones = faceZones(reel.faces, reel.camera, reel.origin, reel.face_margin, el.start, el.end, { canvas: { width: reel.width, height: reel.height }, fallback });
  const worst = worstFaceOverlap(zones, box);
  if (worst.area > 0) problems.push({ kind: "face", detail: `covers ${Math.round(worst.area)} px² of the face area at ${round(worst.at, 2)}s`, area: round(worst.area, 1), at: round(worst.at, 2) });
  if (el.words) {
    const lineH = el.size * 1.3;
    const lines = Math.max(1, Math.round((box.h - 4) / lineH + 0.15));
    if (lines > reel.max_lines) problems.push({ kind: "lines", detail: `${lines} lines` });
    if (el.words.length > reel.max_words) problems.push({ kind: "words", detail: `${el.words.length} words` });
  }
  return problems;
}

/**
 * Worst contrast between the text colour and the picture behind `box` while the element is on
 * screen. The box is undone through the camera zoom to find the footage under it, and the
 * reel's clock is mapped back to the clip's. Returns null when nothing could be sampled.
 */
export function worstContrast(el, box, reel, clip, map, textHex) {
  if (!clip || !box) return null;
  // Every frame of the analysis copy while it is on screen (5 a second), ends included: a shot
  // can turn bright in the last few frames of a caption, and three samples missed that.
  const span = el.end - el.start;
  const edge = Math.min(0.05, span / 4);
  const n = Math.max(3, Math.ceil((span - 2 * edge) / 0.2) + 1);
  const times = Array.from({ length: n }, (_, i) => el.start + edge + ((span - 2 * edge) * i) / (n - 1));
  const text = hexLum(textHex);
  let worst = null;
  for (const t of times) {
    const src = map.toSrc(t);
    if (src === null) continue;
    const s = scaleAt(reel.camera, t) || 1;
    const o = reel.origin;
    const under = { x: o.x + (box.x - o.x) / s, y: o.y + (box.y - o.y) / s, w: box.w / s, h: box.h / s };
    const lum = regionLum(clip, src, under, { width: reel.width, height: reel.height });
    if (lum === null) continue;
    const ratio = contrastRatio(text, lum);
    if (!worst || ratio < worst.ratio) worst = { ratio: round(ratio, 2), at: round(t, 2) };
  }
  return worst;
}

/** Text on screen at the same time must not overlap. The block placed later (titles) gives way. */
export function textOverlaps(results, elements) {
  const list = [...results];
  for (const r of list) r.problems = r.problems.filter((p) => p.kind !== "text");
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const ea = elements.get(a.id);
      const eb = elements.get(b.id);
      if (!ea || !eb || !a.box || !b.box || !(ea.start < eb.end && eb.start < ea.end)) continue;
      if (overlapArea(a.box, b.box) > 0) {
        const loser = a.type === "title" && b.type !== "title" ? a : b.type === "title" && a.type !== "title" ? b : ea.start >= eb.start ? a : b;
        loser.problems.push({ kind: "text", detail: `overlaps ${loser === a ? b.id : a.id}` });
      }
    }
  }
}

// Text drawn straight over the picture; cards and pills carry their own background.
const BARE = (el) => el.type === "caption" || el.kind === "section" || !!el.bare;

async function round1(project, look, only, ctx = {}) {
  const comp = project.file("comp");
  const reel = readJson(join(comp, "reel.json"));
  const minContrast = loadConfig("engine").qa.min_contrast ?? 0;
  if (minContrast && ctx.clip === undefined) ctx.clip = await loadFrames(project.file("work", "analysis.mp4"));
  const map = new TimeMap(readJson(project.file("edl.json")).segments);
  const elements = [
    ...reel.titles.filter((t) => !t.hidden).map((t) => ({ ...t, type: "title" })),
    ...reel.captions.filter((c) => !c.hidden).map((c) => ({ ...c, type: "caption" })),
  ].filter((e) => !only || only.has(e.id));
  const times = [...new Set(elements.map((e) => settledAt(e, look)))].sort((a, b) => a - b);
  const outDir = project.file("qa", "frames");
  rmSync(outDir, { recursive: true, force: true });
  const frames = await measure(comp, times, outDir);
  const byTime = new Map(frames.map((f) => [round(f.time, 3), f]));
  const results = [];
  for (const el of elements) {
    const at = settledAt(el, look);
    const frame = byTime.get(at) || frames.reduce((a, b) => (Math.abs(b.time - at) < Math.abs((a?.time ?? 1e9) - at) ? b : a), null);
    let box = null;
    if (frame) {
      if (el.type === "caption") {
        const hits = frame.elements.filter((x) => x.selector === "#captions" || String(x.selector).includes("rs-cap"));
        box = union(hits.map((h) => toPx(h.box, frame)));
      } else {
        // The engine names an element by its id when it has one, else by its class.
        const sels = TITLE_SELECTORS[el.kind] || [];
        const own = frame.elements.filter((x) => String(x.selector).startsWith(`#${el.id}`));
        // An effect's words are named after it; its shapes are added from its design.
        const hits = el.effect ? frame.elements.filter((x) => String(x.selector).startsWith(`#${el.id}-`)) : own.length ? own : frame.elements.filter((x) => sels.includes(x.selector));
        box = union(hits.map((h) => toPx(h.box, frame)));
        const pad = el.effect || own.length ? { x: 0, y: 0 } : CARD_PAD[el.kind] || { x: 0, y: 0 };
        if (box && el.effect) box = effectBlock(box, el.box);
        else if (box) box = { x: box.x - pad.x, y: box.y - pad.y, w: box.w + 2 * pad.x, h: box.h + 2 * pad.y };
      }
    }
    const problems = checkElement(el, box, reel);
    let contrast = null;
    if (minContrast && BARE(el) && !el.backed) {
      contrast = worstContrast(el, box, reel, ctx.clip, map, el.effect ? effectVars(look).match(/--fx-bare:([^;]+)/)[1] : look.palette.text);
      if (contrast && contrast.ratio < minContrast) problems.push({ kind: "contrast", detail: `text stands out ${contrast.ratio}:1 from the picture at ${contrast.at}s`, ...contrast });
    }
    results.push({ id: el.id, type: el.type, kind: el.kind, zone: el.zone, at, box, problems, contrast, backed: !!el.backed, text: el.text ?? el.words?.map((w) => w.text).join(" "), scale: el.scale ?? 1 });
  }
  // Keep the measurement record, not hundreds of full-size frames.
  for (const d of readdirSync(outDir)) {
    const sub = join(outDir, d);
    for (const f of readdirSync(sub)) if (f.endsWith(".png")) rmSync(join(sub, f));
  }
  return { reel, results };
}

/**
 * Decide a fix for an element that failed. The composer already has its measured size; each
 * round asks for more room around it, and from the second round on, smaller type.
 */
export function nextFix(result, prev = {}) {
  const kinds = new Set(result.problems.map((p) => p.kind));
  const tries = (prev.tries || 0) + 1;
  const fix = { ...prev, tries };
  const smaller = () => round((prev.scale ?? result.scale ?? 1) * 0.88, 3);
  if (kinds.has("face") || kinds.has("text")) {
    fix.clearance = (prev.clearance || 0) + 12;
    if (tries >= 2) fix.scale = smaller();
  }
  if (kinds.has("safe_zone") || kinds.has("lines")) fix.scale = smaller();
  if (kinds.has("contrast")) fix.backing = true;
  return fix;
}

/** Elements whose placement changed between two layout records. */
function moved(before, after) {
  const index = (reel) => new Map([...reel.titles, ...reel.captions].filter((e) => !e.hidden).map((e) => [e.id, e]));
  const a = index(before);
  const out = new Set();
  for (const [id, e] of index(after)) {
    const o = a.get(id);
    const same = o && Math.abs(o.box.x - e.box.x) < 0.5 && Math.abs(o.box.y - e.box.y) < 0.5 && Math.abs(o.box.w - e.box.w) < 0.5 && Math.abs(o.box.h - e.box.h) < 0.5 && (o.scale ?? 1) === (e.scale ?? 1) && o.start === e.start && o.end === e.end && !!o.backed === !!e.backed;
    if (!same) out.add(id);
  }
  return out;
}

export async function qa(projectDir, { fix = true } = {}) {
  const project = Project.open(projectDir);
  const look = readJson(project.file("look.json"));
  const maxRounds = loadConfig("engine").qa.max_fix_rounds;
  const fixesFile = project.file("qa", "fixes.json");
  // Always lay out afresh (under a second) so the check never looks at a stale layout.
  await compose(projectDir);
  const basis = readJson(project.file("comp", "reel.json")).basis;
  const fixesIn = readJson(fixesFile, {});
  const fixes = fixesIn.basis === basis ? fixesIn : { basis, elements: {} };
  const measuredFile = project.file("qa", "measured.json");
  const measuredIn = readJson(measuredFile, {});
  const measured = measuredIn.basis === basis ? measuredIn : { basis, items: {} };
  const remember = (results) => {
    for (const r of results) if (r.box) measured.items[r.id] = { text: r.text, scale: r.scale, backed: r.backed, w: r.box.w, h: r.box.h };
    writeJson(measuredFile, measured);
  };
  const history = [];
  const ctx = {};
  let { reel, results } = await round1(project, look, null, ctx);
  remember(results);
  const all = new Map(results.map((r) => [r.id, r]));
  const elementsOf = (r) => new Map([...r.titles, ...r.captions].filter((e) => !e.hidden).map((e) => [e.id, e]));
  textOverlaps(all.values(), elementsOf(reel));
  for (let roundNo = 1; ; roundNo++) {
    const failing = [...all.values()].filter((r) => r.problems.length);
    history.push({ round: roundNo, checked: results.length, failing: failing.map((f) => ({ id: f.id, problems: f.problems.map((p) => p.kind) })) });
    log("qa round", roundNo, history.at(-1));
    if (!failing.length || !fix || roundNo > maxRounds) break;
    for (const f of failing) fixes.elements[f.id] = nextFix(f, fixes.elements[f.id]);
    writeJson(fixesFile, fixes);
    const before = reel;
    await compose(projectDir);
    reel = readJson(project.file("comp", "reel.json"));
    // Re-measure only what moved; everything else was measured where it still is.
    const changed = moved(before, reel);
    for (const id of all.keys()) if (!elementsOf(reel).has(id)) all.delete(id);
    ({ reel, results } = changed.size ? await round1(project, look, changed, ctx) : { reel, results: [] });
    remember(results);
    for (const r of results) all.set(r.id, r);
    textOverlaps(all.values(), elementsOf(reel));
  }
  const failing = [...all.values()].filter((r) => r.problems.length);
  const report = {
    passed: failing.length === 0,
    checked: all.size,
    rounds: history.length,
    history,
    failing,
    safe_area: reel.safe,
    face_margin: reel.face_margin,
    min_contrast: loadConfig("engine").qa.min_contrast ?? null,
    samples_per_element_every_s: 0.5,
    results: [...all.values()],
  };
  writeJson(project.file("qa", "report.json"), report);
  if (report.passed) project.markStage("qa", { rounds: history.length });
  // Captions left off so they don't cover the face, for Claude to mention in one sentence.
  const steppedAside = {
    close_ups: reel.captions.filter((c) => c.hidden && c.yields_to === "close-up").length,
    opening_line: reel.captions.filter((c) => c.yields_to && c.yields_to !== "close-up").length,
    titles_left_off: reel.titles.filter((t) => t.hidden && t.kind !== "effect").map((t) => t.kind),
    effects_left_off: reel.titles.filter((t) => t.hidden && t.effect).map((t) => t.effect),
    titles_shortened: reel.titles.filter((t) => t.shortened_from).map((t) => t.kind),
  };
  return { passed: report.passed, checked: report.checked, rounds: report.rounds, stepped_aside: steppedAside, failing: failing.map((f) => ({ id: f.id, problems: f.problems })) };
}
