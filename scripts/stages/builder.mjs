// The look builder. Two steps, so Claude's eye does the judging and scripts do the measuring:
//   study  — measure finished reels (the person's own, in Portfolio/, or one they saved from
//            someone else): pace, colour, silences, and a sheet of frames for Claude to look at.
//   make   — build an original look from Claude's choices (a short spec), using only our own
//            fonts, styles and sounds, check it reads, and save it in the person's Looks folder.
// Nothing here copies a logo, watermark, picture or exact layout from a reel: a look is only
// measurements and choices, drawn with our own catalogue.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { contrast, luminance, mix, parseColour, toHsl } from "../lib/colour.mjs";
import { catalogFace, fontCatalog, HIGHLIGHTS, highlightReads, loadLook } from "../lib/look.mjs";
import { ffmpeg, probe } from "../lib/media.mjs";
import { VIDEO_EXT, workspaceRoot } from "../lib/project.mjs";
import { MUSIC, SFX } from "../lib/sound.mjs";
import { ensureDir, round, run, runBuffer, slugify, today, UserError, writeJson } from "../lib/util.mjs";
import { writeOwnLook } from "./looks.mjs";

// ---- Study ------------------------------------------------------------------------------------

/** The reels to study: the files given, or every video in the Portfolio folder. */
export function studyInputs(paths = []) {
  const list = paths.length ? paths : [join(workspaceRoot(), "Portfolio")];
  const files = [];
  for (const p of list) {
    if (!existsSync(p)) throw new UserError("I couldn't find that video.", { code: "not_found", hint: p });
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p).sort()) if (!f.startsWith(".") && VIDEO_EXT.has(extname(f).toLowerCase())) files.push(join(p, f));
    } else files.push(p);
  }
  if (!files.length) throw new UserError("There are no videos in your Portfolio folder yet.", { code: "no_reels" });
  return files.slice(0, 6);
}

/** Shot changes, from the picture alone: times where most of the frame changes at once. */
export async function shotChanges(file, threshold = 0.32) {
  const res = await run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-an", "-vf", `scale=270:-2,select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"], { check: false });
  return [...res.stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => round(Number(m[1]), 2));
}

/** Pauses in the sound: how much of the reel is quiet, and how long the quiet stretches are. */
export async function quietStretches(file) {
  const res = await run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-vn", "-af", "silencedetect=noise=-38dB:d=0.25", "-f", "null", "-"], { check: false });
  return [...res.stderr.matchAll(/silence_duration: ([\d.]+)/g)].map((m) => round(Number(m[1]), 2));
}

/** The picture's main colours: a small palette over frames from the whole reel, commonest first. */
export async function pictureColours(file, duration, count = 6) {
  const step = Math.max(0.5, duration / 24);
  const raw = await runBuffer("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-an", "-vf", `fps=1/${round(step, 3)},scale=48:85,tile=6x4,palettegen=max_colors=${count}:reserve_transparent=0:stats_mode=full`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  // palettegen writes the colours first in a 16x16 grid and fills the rest with black.
  const colours = [];
  for (let i = 0; i + 2 < raw.length && colours.length < count; i += 3) {
    colours.push(`#${[raw[i], raw[i + 1], raw[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`);
  }
  return [...new Set(colours)];
}

/** Mean brightness, saturation and warmth of the picture (0..1, 0..1, -1 cool .. 1 warm). */
export async function pictureMood(file, duration) {
  const raw = await runBuffer("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-an", "-vf", `fps=1/${round(Math.max(0.5, duration / 20), 3)},scale=32:57`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  let n = 0;
  let L = 0;
  let S = 0;
  let warm = 0;
  for (let i = 0; i + 2 < raw.length; i += 3) {
    const [r, g, b] = [raw[i], raw[i + 1], raw[i + 2]];
    const hsl = toHsl({ r, g, b });
    L += hsl.l;
    S += hsl.s * (1 - Math.abs(2 * hsl.l - 1));
    warm += (r - b) / 255;
    n++;
  }
  return n ? { brightness: round(L / n, 2), saturation: round(S / n, 2), warmth: round(warm / n, 2) } : null;
}

/** A sheet of 8 frames from across the reel, for Claude to look at (captions, type, layout). */
export async function frameSheet(file, duration, out) {
  const n = 8;
  const step = duration / (n + 1);
  await ffmpeg(["-v", "error", "-i", file, "-an", "-vf", `fps=1/${round(Math.max(0.2, step), 3)},scale=270:480:force_original_aspect_ratio=decrease,pad=270:480:(ow-iw)/2:(oh-ih)/2,tile=4x2`, "-frames:v", "1", "-q:v", "3", "-y", out]);
  return out;
}

/** Measure each reel and write the study (with frame sheets) for Claude to read. */
export async function study(paths = []) {
  const files = studyInputs(paths);
  const dir = ensureDir(join(workspaceRoot(), "Looks", ".studies", `${today()}-${Date.now().toString(36)}`));
  const reels = [];
  for (const [i, file] of files.entries()) {
    const info = await probe(file);
    const duration = info.duration;
    const [cuts, quiet, colours, mood] = await Promise.all([shotChanges(file), quietStretches(file), pictureColours(file, duration), pictureMood(file, duration)]);
    const sheet = await frameSheet(file, duration, join(dir, `reel-${i + 1}.jpg`));
    const shots = cuts.length + 1;
    reels.push({
      file: basename(file),
      duration: round(duration, 1),
      vertical: info.height > info.width,
      shots,
      cuts_per_min: round((cuts.length / Math.max(1, duration)) * 60, 1),
      average_shot_s: round(duration / shots, 2),
      quiet_share: round(quiet.reduce((a, b) => a + b, 0) / Math.max(1, duration), 2),
      longest_quiet_s: quiet.length ? Math.max(...quiet) : 0,
      colours,
      mood,
      sheet,
    });
  }
  // The pace these reels share, as the builder's pace choices read it.
  const cpm = reels.map((r) => r.cuts_per_min).sort((a, b) => a - b)[Math.floor(reels.length / 2)];
  const quietShare = reels.map((r) => r.quiet_share).sort((a, b) => a - b)[Math.floor(reels.length / 2)];
  // Shot changes set the pace; quiet is a hint only, as music under a reel hides its pauses.
  const pace = cpm >= 20 ? "fast" : cpm >= 9 ? "medium" : quietShare > 0.15 ? "calm" : cpm >= 6 ? "medium" : "calm";
  const result = { study: dir, reels, summary: { pace, cuts_per_min: cpm, quiet_share: quietShare } };
  writeJson(join(dir, "study.json"), result);
  return result;
}

// ---- Make -------------------------------------------------------------------------------------

/** Type choices by feel; each maps to faces in our own catalogue. */
export const TYPE_CHOICES = {
  "serif-italic": { family: "EB Garamond", weight: 400, style: "italic" },
  "serif-bold": { family: "Playfair Display", weight: 700, style: "normal" },
  sans: { family: "Inter", weight: 500, style: "normal" },
  "sans-heavy": { family: "Inter", weight: 800, style: "normal" },
  rounded: { family: "Fredoka", weight: 600, style: "normal" },
  "rounded-bold": { family: "Fredoka", weight: 700, style: "normal" },
  hand: { family: "Caveat", weight: 700, style: "normal" },
  grotesk: { family: "Space Grotesk", weight: 500, style: "normal" },
  "grotesk-bold": { family: "Space Grotesk", weight: 700, style: "normal" },
  mono: { family: "IBM Plex Mono", weight: 500, style: "normal" },
  condensed: { family: "Anton", weight: 400, style: "normal" },
};

/** Caption styles, each drawn by one of our presets' stylesheets. */
export const CAPTION_STYLES = { plain: "linen", pill: "sticker", bar: "mono", outline: "marquee" };
const SIZES = { small: 50, medium: 60, large: 72, huge: 100 };
const PACES = {
  calm: { cut: "natural", every: null, motion: { push_in: 0.03, punch_scale: 1.05, cut_zoom: 1.03 } },
  medium: { cut: "natural", every: 7, motion: { push_in: 0.03, punch_scale: 1.07, cut_zoom: 1.05 } },
  fast: { cut: "tight", every: 3.5, motion: { push_in: 0.05, punch_scale: 1.1, cut_zoom: 1.1 } },
};
const SOUND_KITS = {
  soft: { hook: "chime", title: "chime", emphasis: null, cut: null, end: "chime-low" },
  playful: { hook: "pop", title: "pop", emphasis: "click", cut: null, end: "pop" },
  crisp: { hook: "whoosh", title: "tick", emphasis: null, cut: "tick", end: "tick" },
  loud: { hook: "hit", title: "whoosh", emphasis: null, cut: null, end: "hit" },
  none: { hook: null, title: null, emphasis: null, cut: null, end: null },
};
const ENTRANCES = ["rise-words", "pop-group", "typewriter", "punch-words"];
const EMPHASES = ["colour", "serif-italic", "swipe", "pop"];
// Text in a look must not carry someone's handle, link or watermark line.
const BRANDING = /@\w|https?:|www\.|\.com\b|©|™|®/i;

/** Check a spec and say, in Claude's terms, what to fix. Returns a list of problems. */
export function checkSpec(spec) {
  const p = [];
  if (!spec || typeof spec !== "object") return ["spec must be an object"];
  if (!spec.name?.trim()) p.push("name is required");
  if (spec.replace && typeof spec.replace !== "string") p.push("replace must be the id of one of the person's own looks");
  if (spec.name && spec.name.length > 40) p.push("name is longer than 40 characters");
  for (const k of ["name", "mood", "description", "end_text"]) if (spec[k] && BRANDING.test(spec[k])) p.push(`${k} looks like a handle, link or mark; looks carry no one's branding`);
  if (spec.end_text && spec.end_text.split(/\s+/).length > 6) p.push("end_text has more than 6 words");
  const style = spec.captions?.style ?? "plain";
  if (!CAPTION_STYLES[style]) p.push(`captions.style must be one of ${Object.keys(CAPTION_STYLES).join(", ")}`);
  for (const [k, v] of Object.entries(spec.type || {})) if (["captions", "titles", "label"].includes(k) && !TYPE_CHOICES[v]) p.push(`type.${k} must be one of ${Object.keys(TYPE_CHOICES).join(", ")}`);
  if (spec.type?.case && !["lower", "none", "upper"].includes(spec.type.case)) p.push("type.case must be lower, none or upper");
  if (spec.type?.size && !SIZES[spec.type.size]) p.push(`type.size must be one of ${Object.keys(SIZES).join(", ")}`);
  for (const [k, v] of Object.entries(spec.colours || {})) if (v !== null && !parseColour(v)) p.push(`colours.${k} is not a colour (#RRGGBB)`);
  const words = spec.captions?.words;
  if (words && (!Array.isArray(words) || words.length !== 2 || words[0] < 1 || words[1] < words[0] || words[1] > 5)) p.push("captions.words must be [min, max] with 1 <= min <= max <= 5");
  if (spec.captions?.entrance && !ENTRANCES.includes(spec.captions.entrance)) p.push(`captions.entrance must be one of ${ENTRANCES.join(", ")}`);
  if (spec.captions?.emphasis && !EMPHASES.includes(spec.captions.emphasis)) p.push(`captions.emphasis must be one of ${EMPHASES.join(", ")}`);
  if (spec.captions?.position && !["lower", "middle", "upper"].includes(spec.captions.position)) p.push("captions.position must be lower, middle or upper");
  if (spec.pace && !PACES[spec.pace]) p.push(`pace must be one of ${Object.keys(PACES).join(", ")}`);
  if (spec.sound?.effects && !SOUND_KITS[spec.sound.effects]) p.push(`sound.effects must be one of ${Object.keys(SOUND_KITS).join(", ")}`);
  if (spec.sound?.music && !MUSIC[spec.sound.music]) p.push(`sound.music must be one of ${Object.keys(MUSIC).join(", ")} or null`);
  return p;
}

const ZONES = { lower: ["lower", "lower-high", "upper"], middle: ["lower-high", "middle", "lower"], upper: ["upper", "lower-high", "lower"] };

/** The nearest of two colours that reads on `bg` at `min`:1, or the better of black and white. */
function readableOn(bg, preferred, min = 4.5) {
  const under = [0, 1];
  const worst = (fg) => Math.min(...under.map((u) => contrast(fg, bg, u)));
  if (preferred && worst(preferred) >= min) return preferred;
  return worst("#111111") >= worst("#FFFFFF") ? "#111111" : "#FFFFFF";
}

/** Build the look (look.json and look.css) a spec describes. Pure: nothing is written. */
export function buildLook(spec) {
  const problems = checkSpec(spec);
  if (problems.length) throw new UserError("I couldn't build that look.", { code: "bad_spec", hint: problems.join("; ") });
  const style = spec.captions?.style ?? "plain";
  const base = loadLook(CAPTION_STYLES[style]);
  const look = structuredClone(base.look);
  const c = spec.colours || {};

  // Type: our own catalogue faces, chosen by feel.
  const capType = TYPE_CHOICES[spec.type?.captions] || look.type.body;
  const titleType = TYPE_CHOICES[spec.type?.titles] || look.type.display;
  const labelType = TYPE_CHOICES[spec.type?.label] || look.type.label || capType;
  look.type.body = { ...capType };
  look.type.display = { ...titleType };
  look.type.label = { ...labelType };
  look.fonts = [look.type.body, look.type.display, look.type.label].filter((f, i, a) => a.findIndex((g) => g.family === f.family && g.weight === f.weight && g.style === f.style) === i).map((f) => ({ family: f.family, weight: f.weight, style: f.style }));
  look.type.case = spec.type?.case ?? look.type.case;
  const size = SIZES[spec.type?.size] ?? look.type.caption_size;
  look.type.caption_size = size;
  look.type.caption_min_size = Math.round(size * 0.78);
  const cw = (t) => {
    const face = catalogFace(t.family, t.weight, t.style)?.face.char_width;
    return round((look.type.case === "upper" ? face?.upper : face?.lower) * 1.12 || 0.55, 3);
  };
  look.type.char_width = { body: cw(look.type.body), display: cw(look.type.display) };

  // Colours, kept readable: text on a surface reads 4.5:1; a highlight reads the way it is used.
  const surface = style === "pill" || style === "bar";
  if (c.surface) look.palette.caption_bar = c.surface;
  if (surface) {
    let bar = look.palette.caption_bar;
    const light = luminance(bar, 1) > 0.5;
    const worst = (fg) => Math.min(contrast(fg, bar, 0), contrast(fg, bar, 1));
    let text = readableOn(bar, c.text || (light ? look.palette.ink : look.palette.text));
    // A mid-tone surface carries no text well: move it toward light or dark until it does.
    for (let k = 1; worst(text) < 4.5 && k <= 10; k++) {
      bar = mix(look.palette.caption_bar, light ? "#FFFFFF" : "#000000", k * 0.1);
      text = readableOn(bar, text);
    }
    look.palette.caption_bar = bar;
    if (light) look.palette.ink = text;
    else look.palette.text = text;
    look.palette.backing = bar;
  } else if (c.text) {
    // Bare text over the picture: light text with a shadow (or an outline) reads best.
    look.palette.text = luminance(c.text) >= 0.5 ? c.text : look.palette.text;
  }
  if (c.card) look.palette.card = c.card;
  if (c.accent) look.palette.accent = c.accent;
  const emphasis = spec.captions?.emphasis ?? look.captions.emphasis_motion ?? look.captions.emphasis;
  look.captions.emphasis = emphasis;
  look.captions.emphasis_motion = emphasis === "swipe" ? "swipe" : emphasis === "pop" ? "pop" : null;
  const want = c.highlight || look.palette.highlight;
  look.palette.highlight = highlightReads(look, want) ? want : HIGHLIGHTS.find((h) => highlightReads(look, h)) || look.palette.highlight;
  if (!c.accent) look.palette.accent = look.palette.highlight;

  // Captions.
  if (spec.captions?.words) {
    const [min, max] = spec.captions.words;
    look.captions.words_per_group = { min, max };
    look.captions.max_chars = max <= 2 ? 14 : max <= 3 ? 20 : 24;
  }
  if (spec.captions?.position) look.captions.zones = ZONES[spec.captions.position];
  if (spec.captions?.entrance) look.captions.entrance = spec.captions.entrance;

  // Pace and sound.
  const pace = PACES[spec.pace || "medium"];
  look.pacing = { ...look.pacing, default_cut_mode: pace.cut, beat_zoom_every_s: pace.every };
  Object.assign(look.motion, pace.motion);
  if (spec.sound?.effects) look.sound.sfx = { ...SOUND_KITS[spec.sound.effects] };
  if (spec.sound && "music" in spec.sound) look.sound.music = spec.sound.music;
  if (spec.end_text) look.titles.end.default_text = spec.end_text;

  look.meta = {
    id: slugify(spec.name),
    name: spec.name.trim(),
    mood: spec.mood || look.meta.mood,
    best_for: spec.best_for?.length ? spec.best_for.slice(0, 6) : look.meta.best_for,
    description: spec.description || look.meta.description,
    preview_frame: "middle",
  };
  const css = `${readFileSync(join(base.dir, "look.css"), "utf8")}\n${builderCss(look, emphasis, base.look)}`;
  return { look, css, base: base.look.meta.id };
}

/** CSS layered on the base stylesheet: the chosen type and the highlight style. */
function builderCss(look, emphasis, baseLook) {
  const w = (t) => `font-weight: ${t.weight}; font-style: ${t.style};`;
  const lines = [
    "/* Look builder: the type and highlight chosen for this look, over the base styles. */",
    `.rs-cap-line, .rs-cap-line .rs-w { font-family: var(--rs-body), sans-serif; ${w(look.type.body)} }`,
    `.rs-hook-text, .rs-section-text { font-family: var(--rs-display), serif; ${w(look.type.display)} }`,
    `.rs-section-label { font-family: var(--rs-label), sans-serif; ${w(look.type.label)} }`,
  ];
  if (look.type.case === "upper") lines.push(".rs-hook-text, .rs-section-text, .rs-end-pill { text-transform: uppercase; }");
  if (look.type.case === "lower") lines.push(".rs-hook-text, .rs-section-text { text-transform: lowercase; }");
  if (emphasis === "serif-italic") lines.push(`.rs-em { font-family: var(--rs-display), serif; font-style: italic; color: var(--rs-highlight); }`);
  else if (emphasis === "swipe" && baseLook.meta.id !== "marquee") {
    lines.push(
      ".rs-em { position: relative; isolation: isolate; color: var(--rs-ink); text-shadow: none; padding: 0 0.1em; }",
      ".rs-swipe { position: absolute; left: 0; right: 0; top: 0.06em; bottom: 0.02em; z-index: -1; background: var(--rs-highlight); transform-origin: left center; }",
      ".rs-em:not(:has(.rs-swipe)) { background: var(--rs-highlight); }",
    );
  } else if (emphasis !== "swipe") lines.push(".rs-em { color: var(--rs-highlight); font-style: normal; font-family: inherit; }");
  return `${lines.join("\n")}\n`;
}

/** Build a look from a spec and save it as the person's own. */
export function makeLook(spec) {
  const { look, css, base } = buildLook(spec);
  const saved = writeOwnLook(look, css, { name: spec.name, basedOn: base, description: look.meta.description, mood: look.meta.mood, replace: spec.replace || null });
  return { look: saved.id, name: saved.name, folder: saved.dir, based_on: base, fonts: look.fonts.map((f) => `${f.family} ${f.weight}${f.style === "italic" ? " italic" : ""}`), highlight: look.palette.highlight };
}

/** What the builder offers, for Claude to choose from when writing a spec. */
export function builderOptions() {
  return {
    caption_styles: Object.keys(CAPTION_STYLES),
    type: Object.fromEntries(Object.entries(TYPE_CHOICES).map(([k, v]) => [k, `${v.family} ${v.weight}${v.style === "italic" ? " italic" : ""}`])),
    sizes: Object.keys(SIZES),
    entrances: ENTRANCES,
    emphasis: EMPHASES,
    paces: Object.keys(PACES),
    sound_effects: Object.keys(SOUND_KITS),
    music: Object.keys(MUSIC),
    catalogue: fontCatalog().families.map((f) => ({ family: f.family, category: f.category })),
    sfx: Object.keys(SFX),
  };
}
