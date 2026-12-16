// Looks: a whole edit recipe in one folder (look.json + look.css + optional assets/).
// Built-in looks live in the plugin; looks people make are saved in their workspace Looks/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceRoot } from "./project.mjs";
import { adjust, contrast, luminance, mix, parseColour } from "./colour.mjs";
import { pluginPath, readJson, UserError } from "./util.mjs";

export function lookDirs() {
  return [
    { dir: pluginPath("looks"), builtin: true },
    { dir: join(workspaceRoot(), "Looks"), builtin: false },
  ];
}

export function listLooks() {
  const looks = [];
  for (const { dir, builtin } of lookDirs()) {
    if (!existsSync(dir)) continue;
    for (const id of readdirSync(dir)) {
      const file = join(dir, id, "look.json");
      if (!existsSync(file)) continue;
      try {
        const look = readJson(file);
        looks.push({ id, name: look.meta?.name ?? id, mood: look.meta?.mood ?? "", best_for: look.meta?.best_for ?? [], builtin, dir: join(dir, id), order: look.meta?.order ?? 99, ...(look.meta?.based_on ? { based_on: look.meta.based_on } : {}) });
      } catch {
        // A broken look file is skipped, never fatal.
      }
    }
  }
  // Built-in looks in their set order, then the person's own, newest name order.
  looks.sort((a, b) => Number(a.builtin === false) - Number(b.builtin === false) || a.order - b.order || a.name.localeCompare(b.name));
  return { looks: looks.map(({ order, ...rest }) => rest) };
}

const REQUIRED = ["meta", "type", "palette", "captions", "titles", "pacing", "motion", "sound"];

// ---- Fonts: one shared catalogue (fonts/), so a look names a family and weight and every look,
// built-in or made by the person, uses the same bundled, licensed files. ---------------------
let catalogCache = null;
export function fontCatalog() {
  catalogCache ??= readJson(pluginPath("fonts", "catalog.json"));
  return catalogCache;
}

/** The catalogue face for a family, weight and style, or null. */
export function catalogFace(family, weight = 400, style = "normal") {
  const fam = fontCatalog().families.find((f) => f.family.toLowerCase() === String(family).toLowerCase());
  const face = fam?.faces.find((x) => x.weight === Number(weight) && x.style === (style || "normal"));
  return face ? { fam, face } : null;
}

/** The type roles a look sets text in: display, body and (optional) label. */
export const TYPE_ROLES = ["display", "body", "label"];

/** The CSS name a family is declared under in every reel, so the engine never looks for it online. */
export const faceName = (family) => `RS ${family}`;

/**
 * Every font file a look needs, resolved to a path on disk: from the look's own assets when it
 * lists `files`, otherwise from the catalogue. Fonts not listed in `fonts` but used by a type
 * role are added from the catalogue.
 */
export function lookFonts(look, dir = null) {
  const wanted = [...(look.fonts || [])];
  for (const role of TYPE_ROLES) {
    const r = look.type?.[role];
    if (r?.family && !wanted.some((f) => f.family === r.family && Number(f.weight ?? 400) === Number(r.weight ?? 400) && (f.style || "normal") === (r.style || "normal"))) wanted.push({ family: r.family, weight: r.weight ?? 400, style: r.style || "normal" });
  }
  const out = [];
  const missing = [];
  for (const f of wanted) {
    const weight = Number(f.weight ?? 400);
    const style = f.style || "normal";
    if (f.files && dir) {
      out.push({ family: f.family, face: f.face || faceName(f.family), weight, style, files: Object.fromEntries(Object.entries(f.files).map(([k, v]) => [k, join(dir, "assets", v)])), license: f.license ? join(dir, "assets", f.license) : null });
      continue;
    }
    const hit = catalogFace(f.family, weight, style);
    if (!hit) {
      missing.push(`${f.family} ${weight} ${style}`);
      continue;
    }
    out.push({ family: hit.fam.family, face: faceName(hit.fam.family), weight, style, files: Object.fromEntries(Object.entries(hit.face.files).map(([k, v]) => [k, pluginPath("fonts", v)])), license: pluginPath("fonts", hit.fam.license), char_width: hit.face.char_width });
  }
  return { fonts: out, missing };
}

export function validateLook(look, dir = null) {
  const problems = [];
  const { fonts, missing } = lookFonts(look, dir);
  for (const m of missing) problems.push(`font not in the catalogue: ${m}`);
  for (const f of fonts) for (const file of Object.values(f.files)) if (!existsSync(file)) problems.push(`font file missing: ${file}`);
  for (const k of REQUIRED) if (!look[k]) problems.push(`missing ${k}`);
  const wpg = look.captions?.words_per_group;
  if (wpg && (wpg.min < 1 || wpg.max < wpg.min || wpg.max > 8)) problems.push("captions.words_per_group out of range");
  if (look.captions?.max_lines > 2) problems.push("captions.max_lines must be 1 or 2");
  if (!look.type?.display?.family || !look.type?.body?.family) problems.push("type needs display and body families");
  for (const z of look.captions?.zones ?? []) if (!["upper", "middle", "lower-high", "lower"].includes(z)) problems.push(`unknown zone ${z}`);
  return problems;
}

export function loadLook(id) {
  for (const { dir } of lookDirs()) {
    const folder = join(dir, id);
    const file = join(folder, "look.json");
    if (!existsSync(file)) continue;
    const look = readJson(file);
    const problems = validateLook(look, folder);
    if (problems.length) throw new UserError(`The "${id}" look is damaged, so I can't use it.`, { code: "bad_look", hint: problems.join("; ") });
    const css = existsSync(join(folder, "look.css")) ? readFileSync(join(folder, "look.css"), "utf8") : "";
    return { look, css, dir: folder };
  }
  throw new UserError(`I couldn't find a look called "${id}".`, { code: "no_look" });
}

// ---- Tweaks: the quick-change chips, applied to the reel's own copy of its look -------------
const r1 = (x) => Math.round(x * 100) / 100;
export const TWEAKS = {
  "bigger-captions": (l) => {
    // Never smaller than it was: a look with huge type stays huge.
    l.type.caption_size = Math.max(l.type.caption_size, Math.min(132, Math.round(l.type.caption_size * 1.15)));
    l.type.caption_min_size = Math.max(l.type.caption_min_size, Math.min(104, Math.round(l.type.caption_min_size * 1.15)));
    l.captions.max_chars = Math.max(14, Math.round(l.captions.max_chars * 0.88));
  },
  "smaller-captions": (l) => {
    l.type.caption_size = Math.max(40, Math.round(l.type.caption_size * 0.88));
    l.type.caption_min_size = Math.max(32, Math.round(l.type.caption_min_size * 0.88));
    l.captions.max_chars = Math.min(40, Math.round(l.captions.max_chars * 1.12));
  },
  "less-sound": (l) => {
    l.sound.sfx_volume = r1(l.sound.sfx_volume * 0.5);
    l.sound.music_volume = r1(l.sound.music_volume * 0.6);
  },
  "more-sound": (l) => {
    l.sound.sfx_volume = r1(Math.min(1, l.sound.sfx_volume * 1.5));
    l.sound.music_volume = r1(Math.min(1, l.sound.music_volume * 1.4));
  },
  // Pace: how much the camera moves, and how often the look's own zoom beats come.
  calmer: (l) => {
    l.motion.push_in = r1(l.motion.push_in * 0.5);
    l.motion.punch_scale = r1(1 + (l.motion.punch_scale - 1) * 0.5);
    l.motion.cut_zoom = r1(1 + (l.motion.cut_zoom - 1) * 0.5);
    const every = l.pacing.beat_zoom_every_s;
    l.pacing.beat_zoom_every_s = every ? (every * 1.6 > 14 ? null : r1(every * 1.6)) : null;
  },
  livelier: (l) => {
    l.motion.push_in = r1(Math.min(0.08, l.motion.push_in * 1.6));
    l.motion.punch_scale = r1(Math.min(1.15, 1 + (l.motion.punch_scale - 1) * 1.6));
    l.motion.cut_zoom = r1(Math.min(1.1, 1 + (l.motion.cut_zoom - 1) * 1.6));
    const every = l.pacing.beat_zoom_every_s;
    l.pacing.beat_zoom_every_s = every ? Math.max(2, r1(every * 0.65)) : 8;
  },
  // Colour: warmer or cooler accents, highlight and tinted surfaces, never at the cost of reading.
  "warmer-colours": (l) => shiftPalette(l, 1),
  "cooler-colours": (l) => shiftPalette(l, -1),
  "new-highlight": (l) => {
    const current = String(l.palette.highlight).toUpperCase();
    const start = Math.max(0, HIGHLIGHTS.indexOf(current));
    for (let k = 1; k <= HIGHLIGHTS.length; k++) {
      const pick = HIGHLIGHTS[(start + k) % HIGHLIGHTS.length];
      if (pick === current || !highlightReads(l, pick)) continue;
      l.palette.highlight = pick;
      if (l.palette.accent?.toUpperCase() === current) l.palette.accent = pick;
      return;
    }
  },
};

/** Highlight colours to cycle through, light ones (for dark bars and bare text) and deep ones (for
 * light pills): cream, butter, yellow, lime, sky, pink, lilac, coral, blue, green, violet, raspberry. */
export const HIGHLIGHTS = ["#F2DFBD", "#FFC94A", "#FFE14D", "#C8FF4D", "#7CC4FF", "#FF7AC6", "#B9A2FF", "#E8502F", "#1F7AE0", "#2E9E5B", "#8A4FFF", "#D6336C"];

/** Does a highlight colour read in this look? Checked the way the look uses it. */
export function highlightReads(l, colour) {
  if (l.captions.emphasis_motion === "swipe" || l.captions.emphasis === "swipe") return contrast(l.palette.ink, colour) >= 4.5;
  if (l.captions.surface && l.palette.caption_bar) return Math.min(contrast(colour, l.palette.caption_bar, 0), contrast(colour, l.palette.caption_bar, 1)) >= 3;
  // Over the picture with a shadow: a light colour.
  return luminance(colour) >= 0.35;
}

/** Text on the look's own surface still reads (4.5:1 over dark and bright pictures). */
function surfaceReads(l) {
  if (!l.captions.surface || !l.palette.caption_bar) return true;
  const text = l.palette.caption_bar && luminance(l.palette.caption_bar, 1) > 0.5 ? l.palette.ink : l.palette.text;
  return Math.min(contrast(text, l.palette.caption_bar, 0), contrast(text, l.palette.caption_bar, 1)) >= 4.5;
}

/** Warmer (+1) or cooler (-1): colourful colours step their hue toward or away from orange;
 * near-neutral ones (cream, white, black, grey bars) take a light warm or cool tint. */
export function shiftColour(c, dir) {
  const p = parseColour(c);
  if (!p) return c;
  const chroma = (Math.max(p.r, p.g, p.b) - Math.min(p.r, p.g, p.b)) / 255;
  if (chroma < 0.25) {
    const light = luminance(c) > 0.4;
    const tint = dir > 0 ? (light ? "#FFC890" : "#4A2810") : light ? "#C8DCFF" : "#10203F";
    return mix(c, tint, chroma < 0.08 ? 0.18 : 0.35);
  }
  return adjust(c, ({ h, s, l }) => {
    const d = ((30 - h + 540) % 360) - 180; // signed distance to orange
    const step = dir > 0 ? Math.sign(d) * Math.min(Math.abs(d), 22) : -Math.sign(d || 1) * 22;
    // Already close to orange: warmer also means richer, so the change still shows.
    const richer = dir > 0 && Math.abs(d) < 22 ? 0.15 * (1 - Math.abs(d) / 22) : 0;
    return { h: (h + step + 360) % 360, s: Math.min(1, s + richer), l };
  });
}

function shiftPalette(l, dir) {
  const before = { ...l.palette };
  for (const k of ["accent", "highlight", "text", "ink", "caption_bar", "backing", "background", "card"]) if (l.palette[k]) l.palette[k] = shiftColour(l.palette[k], dir);
  // A highlight that would stop reading is first deepened or lightened a little, the way it was
  // used; only if that fails does it go back to what it was.
  if (!highlightReads(l, l.palette.highlight)) {
    const shifted = l.palette.highlight;
    const towardLight = luminance(before.highlight) > 0.5;
    const tries = [1, 2, 3, 4].map((k) => adjust(shifted, ({ h, s, l: li }) => ({ h, s, l: Math.max(0, Math.min(1, li + (towardLight ? 0.04 : -0.05) * k)) })));
    l.palette.highlight = tries.find((c) => highlightReads(l, c)) || before.highlight;
    if (before.accent === before.highlight) l.palette.accent = l.palette.highlight;
  }
  if (!surfaceReads(l)) Object.assign(l.palette, { text: before.text, ink: before.ink, caption_bar: before.caption_bar, backing: before.backing });
}

/** Apply a named tweak to `look` in place; returns the look. */
export function applyTweak(look, name) {
  const fn = TWEAKS[name];
  if (!fn) throw new UserError(`I don't know how to make that change yet.`, { code: "unknown_tweak", hint: `${name}; known: ${Object.keys(TWEAKS).join(", ")}` });
  fn(look);
  const problems = validateLook(look);
  if (problems.length) throw new UserError("That change would break the look, so I left it as it was.", { code: "bad_tweak", hint: problems.join("; ") });
  return look;
}
