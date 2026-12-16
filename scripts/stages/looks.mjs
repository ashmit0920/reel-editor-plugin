// The person's own looks: save the look a reel ended up with (after quick changes) into
// ~/Reel Studio/Looks/<id>/, so it can be picked for the next reel like any preset.
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listLooks, loadLook, validateLook } from "../lib/look.mjs";
import { Project, workspaceRoot } from "../lib/project.mjs";
import { readJson, UserError, writeJson } from "../lib/util.mjs";

/** Plain words for each quick change, for the saved look's description. */
export const TWEAK_WORDS = {
  "bigger-captions": "bigger captions",
  "smaller-captions": "smaller captions",
  "less-sound": "less sound",
  "more-sound": "more sound",
  calmer: "a calmer pace",
  livelier: "a livelier pace",
  "warmer-colours": "warmer colours",
  "cooler-colours": "cooler colours",
  "new-highlight": "a new highlight colour",
};

/** A folder-safe id from a name: "Ana's Calm Look" -> "anas-calm-look". */
export function lookId(name) {
  const id = String(name).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return id || "my-look";
}

/** An id no look uses yet: built-in names are never reused, the person's own get -2, -3. */
function freeId(base) {
  const taken = new Set(listLooks().looks.map((l) => l.id));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** Repeated changes read once: "bigger captions" twice is still "bigger captions". */
function describeChanges(tweaks) {
  const words = [...new Set((tweaks || []).map((t) => TWEAK_WORDS[t]).filter(Boolean))];
  if (!words.length) return "";
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/**
 * Write a look into the person's Looks folder and return its id. `look` is a whole look.json;
 * `css` its stylesheet, as text or as `{ file }`. Validated first, so a saved look always loads.
 */
export function writeOwnLook(look, css, { name, basedOn = null, description = null, mood = null, replace = null } = {}) {
  if (!name?.trim()) throw new UserError("Give your look a name first.", { code: "missing_name" });
  // Replacing is only for the person's own looks; a preset is never overwritten.
  if (replace && !listLooks().looks.some((l) => l.id === replace && !l.builtin)) throw new UserError("I can only change looks you made.", { code: "not_own_look", hint: replace });
  const id = replace || freeId(lookId(name));
  const out = structuredClone(look);
  out.meta = {
    ...out.meta,
    id,
    name: name.trim().slice(0, 40),
    mood: mood || out.meta?.mood || "",
    description: description || out.meta?.description || "",
    order: 99,
    based_on: basedOn,
    created: new Date().toISOString().slice(0, 10),
  };
  const problems = validateLook(out);
  if (problems.length) throw new UserError("I couldn't save that look because part of it doesn't work.", { code: "bad_look", hint: problems.join("; ") });
  const root = join(workspaceRoot(), "Looks");
  mkdirSync(root, { recursive: true });
  // Write into a temporary folder and move it into place, so a half-written look never appears.
  const tmp = join(root, `.${id}.tmp`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeJson(join(tmp, "look.json"), out);
  if (typeof css === "string") writeFileSync(join(tmp, "look.css"), css.replace(/<\/style/gi, ""), "utf8");
  else if (css?.file && existsSync(css.file)) copyFileSync(css.file, join(tmp, "look.css"));
  const dir = join(root, id);
  if (replace) {
    const old = join(root, `.${id}.old`);
    rmSync(old, { recursive: true, force: true });
    renameSync(dir, old);
    renameSync(tmp, dir);
    rmSync(old, { recursive: true, force: true });
    return { id, name: out.meta.name, dir, replaced: true };
  }
  if (existsSync(dir)) throw new UserError("A look with that name was just saved; try another name.", { code: "look_exists" });
  renameSync(tmp, dir);
  return { id, name: out.meta.name, dir };
}

/** Save the look this reel ended up with, quick changes included, as the person's own. */
export function saveLook(projectDir, name) {
  const project = Project.open(projectDir);
  if (!existsSync(project.file("look.json"))) throw new UserError("Pick a look for this reel first.", { code: "no_look" });
  const look = readJson(project.file("look.json"));
  const base = project.meta.look ?? look.meta?.id;
  const baseName = (() => {
    try {
      return loadLook(base).look.meta.name;
    } catch {
      return look.meta?.name ?? base;
    }
  })();
  const changes = describeChanges(project.meta.tweaks);
  const description = changes ? `Based on ${baseName}, with ${changes}.` : `Based on ${baseName}.`;
  const saved = writeOwnLook(look, { file: project.file("look.css") }, { name, basedOn: base, description });
  project.update({ saved_look: saved.id });
  return { look: saved.id, name: saved.name, description, folder: saved.dir };
}
