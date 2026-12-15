// Looks: a whole edit recipe in one folder (look.json + look.css + optional assets/).
// Built-in looks live in the plugin; looks people make are saved in their workspace Looks/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceRoot } from "./project.mjs";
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
        looks.push({ id, name: look.meta?.name ?? id, mood: look.meta?.mood ?? "", best_for: look.meta?.best_for ?? [], builtin, dir: join(dir, id) });
      } catch {
        // A broken look file is skipped, never fatal.
      }
    }
  }
  return { looks };
}

const REQUIRED = ["meta", "type", "palette", "captions", "titles", "pacing", "motion", "sound"];

export function validateLook(look, dir = null) {
  const problems = [];
  for (const f of look.fonts || []) {
    if (!f.family || !f.face || !f.files || !Object.keys(f.files).length) problems.push(`font ${f.family || "?"} needs family, face and files`);
    if (dir) for (const file of Object.values(f.files || {})) if (!existsSync(join(dir, "assets", file))) problems.push(`font file missing: ${file}`);
  }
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
    l.type.caption_size = Math.min(88, Math.round(l.type.caption_size * 1.15));
    l.type.caption_min_size = Math.min(72, Math.round(l.type.caption_min_size * 1.15));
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
  calmer: (l) => {
    l.motion.push_in = r1(l.motion.push_in * 0.5);
    l.motion.punch_scale = r1(1 + (l.motion.punch_scale - 1) * 0.5);
    l.motion.cut_zoom = r1(1 + (l.motion.cut_zoom - 1) * 0.5);
  },
  livelier: (l) => {
    l.motion.push_in = r1(Math.min(0.08, l.motion.push_in * 1.6));
    l.motion.punch_scale = r1(Math.min(1.15, 1 + (l.motion.punch_scale - 1) * 1.6));
    l.motion.cut_zoom = r1(Math.min(1.1, 1 + (l.motion.cut_zoom - 1) * 1.6));
  },
};

/** Apply a named tweak to `look` in place; returns the look. */
export function applyTweak(look, name) {
  const fn = TWEAKS[name];
  if (!fn) throw new UserError(`I don't know how to make that change yet.`, { code: "unknown_tweak", hint: `${name}; known: ${Object.keys(TWEAKS).join(", ")}` });
  fn(look);
  const problems = validateLook(look);
  if (problems.length) throw new UserError("That change would break the look, so I left it as it was.", { code: "bad_tweak", hint: problems.join("; ") });
  return look;
}
