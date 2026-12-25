// Footage sorter: looks at every file in a folder, suggests what each one is, and (only once the
// person has seen and approved the plan) renames the files and puts them in folders. Every move
// is written to an undo log before it happens. Nothing is uploaded, changed or deleted: files are
// only ever renamed, and never over another file.
//   sort-scan <folder>     look at the files; writes contact sheets for Claude to look at
//   sort-plan <sort>       Claude's names and categories -> the table the person approves
//   sort-apply <sort>      needs --confirm <plan>, the stamp of the table they saw
//   sort-undo <sort>       puts everything back
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, linkSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, parse, relative, resolve, sep } from "node:path";
import { decodePcm, energyEnvelope, ffmpeg, ffprobe, probe } from "../lib/media.mjs";
import { VIDEO_EXT, workspaceRoot } from "../lib/project.mjs";
import { ensureDir, log, readJson, round, run, slugify, today, UserError, writeJson, writeText } from "../lib/util.mjs";
import { measureFaces } from "./normalise.mjs";

export const CATEGORIES = {
  "talking-head": "Talking head",
  "b-roll": "B-roll",
  photos: "Photos",
  screenshots: "Screenshots",
  music: "Music",
  "sound-effects": "Sound effects",
};
export const MAX_FILES = 300;
const IMAGE = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".gif", ".tif", ".tiff", ".dng"]);
const AUDIO = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".aif", ".aiff"]);
// Small companion files that belong to a clip or photo of the same name; they move with it.
const SIDECAR = new Set([".aae", ".xmp", ".srt", ".thm", ".lrf", ".lrv"]);
const PER_SHEET = 8;

const sortsDir = () => join(workspaceRoot(), "Projects", "_sorts");
const sortDir = (id) => join(sortsDir(), id);

const kindOf = (name) => {
  const ext = extname(name).toLowerCase();
  return VIDEO_EXT.has(ext) ? "video" : IMAGE.has(ext) ? "image" : AUDIO.has(ext) ? "audio" : null;
};

function load(id, file) {
  const valid = id && basename(id) === id && existsSync(join(sortDir(id), "scan.json"));
  if (!valid) throw new UserError("I couldn't find that sorting job.", { code: "no_sort" });
  const path = join(sortDir(id), file);
  if (!existsSync(path)) throw new UserError("There's no sorting plan to use yet.", { code: "no_sort_plan" });
  return readJson(path);
}

const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
const real = (p) => (existsSync(p) ? realpathSync(p) : resolve(p));

/** The folder to sort, or a plain refusal: never the whole home folder, a disk, or the studio's own. */
export function checkFolder(folder) {
  const dir = resolve(folder);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new UserError("I couldn't find that folder.", { code: "not_found" });
  const r = real(dir);
  if (r === parse(r).root || r === real(homedir())) throw new UserError("That folder is too broad to sort, so pick the one your footage is in.", { code: "sort_protected" });
  const studio = real(workspaceRoot());
  if (within(r, studio) || within(studio, r)) throw new UserError("I leave Reel Studio's own folders as they are, so pick another folder.", { code: "sort_protected" });
  return dir;
}

function listFiles(dir, deep) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
      if (name.startsWith(".")) continue;
      const full = join(d, name);
      const s = lstatSync(full);
      if (s.isDirectory()) {
        // App packages (a photo library, an editing project) look like folders; leave them whole.
        if (deep && !extname(name)) walk(full);
      } else if (s.isFile()) out.push({ path: full, name, size: s.size, mtime: s.mtimeMs });
    }
  };
  walk(dir);
  return out;
}

/** Voice has gaps; music mostly doesn't. Enough for a first guess Claude can overrule. */
export function soundOf(db) {
  if (!db.length) return "none";
  const s = [...db].sort((a, b) => a - b);
  const at = (p) => s[Math.floor((s.length - 1) * p)];
  if (at(0.9) < -50) return "silent";
  return at(0.9) - at(0.1) >= 18 ? "voice-like" : "steady";
}

/** A first guess from what was measured, with the reason in a few words. */
export function guess(f) {
  const n = f.name.toLowerCase();
  if (f.kind === "image") {
    if (/screen ?-?_?shot|bildschirmfoto|captura|capture d/.test(n)) return { category: "screenshots", why: "named like a screenshot", sure: true };
    if (f.width && f.height && f.ext === ".png" && !f.camera) return { category: "screenshots", why: "a PNG with no camera details", sure: false };
    return { category: "photos", why: "a picture", sure: Boolean(f.camera) };
  }
  if (f.kind === "audio") {
    if (f.duration && f.duration < 12) return { category: "sound-effects", why: "a sound under 12 seconds", sure: f.duration < 6 };
    return { category: "music", why: f.sound === "voice-like" ? "a long sound that may be a voice" : "a long steady sound", sure: f.sound === "steady" && f.duration > 45 };
  }
  if (/screen ?-?_?record|rpreplay/.test(n)) return { category: "screenshots", why: "a screen recording", sure: true };
  if (f.face_share >= 0.6 && f.sound === "voice-like") return { category: "talking-head", why: "a face and a voice nearly all the way", sure: true };
  if (f.face_share >= 0.6 && f.sound !== "silent" && f.sound !== "none") return { category: "talking-head", why: "a face nearly all the way", sure: false };
  return { category: "b-roll", why: f.face_share > 0.2 ? "a face only some of the time" : "no one talking to the camera", sure: f.face_share < 0.2 };
}

const dayOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function look(f, dir, i) {
  const out = { n: i + 1, name: f.name, path: f.path, ext: extname(f.name).toLowerCase(), kind: f.kind, size: f.size, mtime: f.mtime, date: dayOf(f.mtime) };
  let info;
  try {
    info = await ffprobe(f.path);
  } catch {
    return { ...out, unreadable: true, category: f.kind === "image" ? "photos" : f.kind === "audio" ? "music" : "b-roll", why: "I couldn't open it, so this is from its name only", sure: false };
  }
  const v = info.streams?.find((s) => s.codec_type === "video");
  const a = info.streams?.find((s) => s.codec_type === "audio");
  out.duration = f.kind === "image" ? null : round(Number(info.format?.duration || 0), 1);
  if (v) Object.assign(out, { width: v.width, height: v.height });
  // A phone clip is stored on its side; the faces are looked for the way it's shown.
  if (v && f.kind === "video") {
    const shown = await probe(f.path);
    Object.assign(out, { width: shown.width, height: shown.height });
  }
  try {
    const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format_tags=creation_time,com.apple.quicktime.creationdate:stream_tags=creation_time", "-show_entries", "frame_tags=DateTimeOriginal,Model", ...(f.kind === "image" ? ["-read_intervals", "%+#1", "-show_frames"] : []), "-of", "json", f.path]);
    const text = stdout;
    const taken = text.match(/"DateTimeOriginal":\s*"(\d{4}):(\d\d):(\d\d)/) || text.match(/"com\.apple\.quicktime\.creationdate":\s*"(\d{4})-(\d\d)-(\d\d)/) || text.match(/"creation_time":\s*"(\d{4})-(\d\d)-(\d\d)/);
    if (taken && Number(taken[1]) > 1990) out.date = `${taken[1]}-${taken[2]}-${taken[3]}`;
    out.camera = /"Model"/.test(text);
  } catch {
    // The file's own date is used instead.
  }
  if (f.kind !== "image") {
    out.sound = "none";
    if (a) {
      try {
        const clip = join(dir, `.sound-${i}.wav`);
        await ffmpeg(["-v", "error", "-ss", String(round(Math.max(0, out.duration / 2 - 10), 2)), "-t", "20", "-i", f.path, "-vn", "-ac", "1", "-ar", "16000", clip]);
        out.sound = soundOf(energyEnvelope(await decodePcm(clip)).db);
        unlinkSync(clip);
      } catch (e) {
        log("sound sample failed", f.name, String(e).slice(0, 200));
      }
    }
  }
  if (f.kind === "video") {
    try {
      const every = Math.max(0.5, out.duration / 8);
      const faces = await measureFaces(f.path, { every, duration: out.duration, width: out.width, height: out.height });
      out.face_share = round(faces.sampled ? faces.boxes.length / faces.sampled : 0, 2);
    } catch (e) {
      log("face sample failed", f.name, String(e).slice(0, 200));
      out.face_share = 0;
    }
  }
  if (f.kind !== "audio") {
    // One row of the contact sheet: three moments of a clip, or the picture itself.
    const row = join(dir, `.row-${i}.jpg`);
    const pad = "scale=300:300:force_original_aspect_ratio=decrease,pad=300:300:(ow-iw)/2:(oh-ih)/2:color=0x202020";
    try {
      if (f.kind === "image") await ffmpeg(["-v", "error", "-i", f.path, "-frames:v", "1", "-vf", `${pad},pad=900:300:0:0:color=0x202020`, row]);
      else {
        const at = [0.15, 0.5, 0.85].map((x) => String(round(out.duration * x, 2)));
        await ffmpeg(["-v", "error", ...at.flatMap((t) => ["-ss", t, "-i", f.path]), "-filter_complex", `${[0, 1, 2].map((k) => `[${k}:v]${pad},setsar=1[r${k}]`).join(";")};[r0][r1][r2]hstack=inputs=3`, "-frames:v", "1", row]);
      }
      out.row = row;
    } catch (e) {
      log("frames failed", f.name, String(e).slice(0, 200));
    }
  }
  return { ...out, ...guess(out) };
}

/** Look at every file in a folder. Reads only; the notes and sheets go in the studio's own folder. */
export async function sortScan(folder, { deep = false, folders = null } = {}) {
  const dir = checkFolder(folder);
  const all = listFiles(dir, deep);
  const files = all.map((f) => ({ ...f, kind: kindOf(f.name) }));
  const media = files.filter((f) => f.kind);
  if (!media.length) throw new UserError("There are no videos, pictures or sounds in that folder.", { code: "nothing_to_sort" });
  if (media.length > MAX_FILES) throw new UserError(`That folder has more than ${MAX_FILES} files, so sort a smaller one first.`, { code: "too_many_files" });
  const wanted = (folders || []).map((s) => String(s).trim()).filter(Boolean);
  if (wanted.some((w) => !safeFolder(w))) throw new UserError("One of those folder names won't work on every computer, so try plain words.", { code: "bad_folder_name" });
  const base = `${today()}-${slugify(basename(dir))}`;
  let id = base;
  for (let i = 2; existsSync(sortDir(id)); i++) id = `${base}-${i}`;
  const notes = ensureDir(sortDir(id));

  const seen = new Array(media.length);
  let next = 0;
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (next < media.length) {
      const i = next++;
      seen[i] = await look(media[i], notes, i);
    }
  }));

  // Contact sheets, eight files to a sheet, top to bottom in number order.
  const pictured = seen.filter((f) => f.row);
  const sheets = [];
  for (let i = 0; i < pictured.length; i += PER_SHEET) {
    const part = pictured.slice(i, i + PER_SHEET);
    const sheet = join(notes, `sheet-${sheets.length + 1}.jpg`);
    if (part.length === 1) await ffmpeg(["-v", "error", "-i", part[0].row, sheet]);
    else await ffmpeg(["-v", "error", ...part.flatMap((f) => ["-i", f.row]), "-filter_complex", `${part.map((_, k) => `[${k}]`).join("")}vstack=inputs=${part.length}`, "-q:v", "4", sheet]);
    sheets.push({ picture: sheet, rows: part.map((f) => f.n) });
  }
  for (const f of seen) if (f.row) (unlinkSync(f.row), delete f.row);

  const left = files.filter((f) => !f.kind && !SIDECAR.has(extname(f.name).toLowerCase())).map((f) => f.name);
  writeJson(join(notes, "scan.json"), { schema: 1, id, folder: dir, deep, created: new Date().toISOString(), own_folders: wanted, files: seen, left_alone: left });
  return {
    sort: id,
    folder: dir,
    files: seen.map(({ n, name, kind, date, duration, face_share, sound, category, why, sure, unreadable }) => ({ n, name, kind, date, ...(duration ? { duration } : {}), ...(face_share !== undefined ? { face_share } : {}), ...(sound ? { sound } : {}), suggested: category, why, sure, ...(unreadable ? { unreadable } : {}) })),
    sheets,
    categories: wanted.length ? wanted : Object.keys(CATEGORIES),
    left_alone: left,
  };
}

/** A folder name that is safe on every computer, or null. */
export function safeFolder(name) {
  const s = String(name || "").trim();
  if (!s || s.length > 60 || /[\\/:*?"<>|\x00-\x1f]/.test(s) || /^\.|[. ]$/.test(s) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) return null;
  return s;
}

/**
 * Names and folders for every file. `choices` is Claude's reading: [{n, category, name}] with
 * `skip: true` for a file to leave where it is. Files not mentioned keep the first guess.
 */
export function buildSortPlan(scan, choices = [], exists = existsSync) {
  const problems = [];
  const own = scan.own_folders || [];
  const by = new Map(choices.map((c) => [Number(c.n), c]));
  for (const n of by.keys()) if (!scan.files.some((f) => f.n === n)) problems.push(`there is no file number ${n}`);
  const moves = [];
  const skipped = [];
  const used = new Map();
  // Where files already are; anything leaving frees its old name only at the end, so avoid them all.
  const taken = new Set(scan.files.map((f) => f.path.toLowerCase()));
  for (const f of scan.files) {
    const c = by.get(f.n) || {};
    if (c.skip) {
      skipped.push(f.name);
      continue;
    }
    const category = c.category ?? f.category;
    const known = own.length ? own.find((o) => o.toLowerCase() === String(category).toLowerCase()) : CATEGORIES[category];
    const folder = known ? safeFolder(known) : null;
    if (!folder) {
      problems.push(own.length ? `file ${f.n}: "${category}" isn't one of their folders (${own.join(", ")})` : `file ${f.n}: "${category}" isn't a category (${Object.keys(CATEGORIES).join(", ")})`);
      continue;
    }
    const tail = own.length ? "" : category === "photos" ? "photo" : category === "screenshots" ? "screenshot" : category === "sound-effects" ? "sound" : category;
    const words = slugify(c.name || basename(f.name, extname(f.name)), 50) || "clip";
    const stem = `${f.date}_${!tail || words.includes(tail) ? words : `${words}-${tail}`}`;
    const key = `${folder}/${stem}`.toLowerCase();
    let to;
    let nn = used.get(key) || 0;
    do {
      nn++;
      to = join(scan.folder, folder, `${stem}_${String(nn).padStart(2, "0")}${f.ext}`);
    } while (taken.has(to.toLowerCase()) || exists(to));
    used.set(key, nn);
    taken.add(to.toLowerCase());
    moves.push({ n: f.n, from: f.path, to, size: f.size, mtime: f.mtime, folder });
  }
  return { moves, skipped, problems };
}

export function sortTable(scan, plan) {
  const rel = (p) => relative(scan.folder, p).split(sep).join("/");
  const count = {};
  for (const m of plan.moves) count[m.folder] = (count[m.folder] || 0) + 1;
  return [
    `**${plan.moves.length} files** in ${Object.entries(count).map(([k, v]) => `${k} (${v})`).join(", ")}`,
    "",
    "| Now | New name | Folder |",
    "|---|---|---|",
    ...plan.moves.map((m) => `| ${rel(m.from).replace(/\|/g, "\\|")} | ${basename(m.to)} | ${m.folder} |`),
    ...(plan.skipped.length ? ["", `Staying where they are: ${plan.skipped.join(", ")}`] : []),
    ...(scan.left_alone.length ? ["", `Not footage, left alone: ${scan.left_alone.join(", ")}`] : []),
    "",
  ].join("\n");
}

const stampOf = (moves) => createHash("sha1").update(JSON.stringify(moves.map((m) => [m.from, m.to]))).digest("hex").slice(0, 10);

export function sortPlan(id, choices = []) {
  const scan = load(id, "scan.json");
  if (!Array.isArray(choices)) throw new UserError("I couldn't read that sorting plan.", { code: "no_sort_plan", hint: "the plan is a list of {n, category, name}" });
  const plan = buildSortPlan(scan, choices);
  // Companion files keep their clip's name.
  for (const m of plan.moves) {
    const stem = m.from.slice(0, -extname(m.from).length);
    m.with = readdirSync(dirname(m.from)).filter((x) => SIDECAR.has(extname(x).toLowerCase()) && join(dirname(m.from), x.slice(0, -extname(x).length)).toLowerCase() === stem.toLowerCase()).map((x) => ({ from: join(dirname(m.from), x), to: m.to.slice(0, -extname(m.to).length) + extname(x).toLowerCase() }));
  }
  const table = sortTable(scan, plan);
  // A plan with something wrong in it has no stamp, so it can't be used.
  const confirm = plan.problems.length ? null : stampOf(plan.moves);
  writeJson(join(sortDir(id), "plan.json"), { confirm, moves: plan.moves, skipped: plan.skipped });
  writeText(join(sortDir(id), "plan.md"), table);
  return { sort: id, ok_plan: plan.problems.length === 0, problems: plan.problems, confirm, files: plan.moves.length, table };
}

/** Rename without ever replacing a file: a second name first (which fails if it's taken), then drop the old. */
function moveFile(from, to) {
  if (existsSync(to)) throw Object.assign(new Error("target exists"), { code: "EEXIST" });
  try {
    linkSync(from, to);
  } catch (e) {
    if (e.code === "EEXIST") throw e;
    // Some memory cards and drives can't give a file two names.
    renameSync(from, to);
    return;
  }
  unlinkSync(from);
}

export function sortApply(id, { confirm } = {}) {
  const scan = load(id, "scan.json");
  const plan = load(id, "plan.json");
  if (!confirm || confirm !== plan.confirm || stampOf(plan.moves) !== plan.confirm) throw new UserError("The plan needs your OK before I move anything.", { code: "not_approved" });
  checkFolder(scan.folder);
  const undo = join(sortDir(id), "undo.jsonl");
  if (existsSync(undo)) throw new UserError("Those files have already been sorted.", { code: "already_sorted" });
  writeFileSync(undo, "");
  const note = (x) => appendFileSync(undo, `${JSON.stringify(x)}\n`);
  let moved = 0;
  const skipped = [];
  for (const m of plan.moves) {
    try {
      const s = lstatSync(m.from);
      if (!s.isFile() || s.size !== m.size || Math.abs(s.mtimeMs - m.mtime) > 2000) throw Object.assign(new Error("changed"), { code: "CHANGED" });
      const folder = dirname(m.to);
      if (!existsSync(folder)) {
        note({ made: folder });
        ensureDir(folder);
      }
      for (const x of [m, ...(m.with || [])]) {
        note({ from: x.from, to: x.to });
        moveFile(x.from, x.to);
      }
      moved++;
    } catch (e) {
      log("sort move failed", m.from, String(e));
      skipped.push({ name: basename(m.from), why: e.code === "ENOENT" ? "it isn't there any more" : e.code === "CHANGED" ? "it changed since I looked" : e.code === "EEXIST" ? "another file has that name" : "your computer wouldn't let me move it" });
    }
  }
  return { sort: id, moved, skipped, undo_log: undo, folder: scan.folder };
}

export function sortUndo(id) {
  const scan = load(id, "scan.json");
  const undo = join(sortDir(id), "undo.jsonl");
  if (!existsSync(undo)) throw new UserError("Nothing has been moved, so there's nothing to put back.", { code: "nothing_to_undo" });
  const lines = readFileSync(undo, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).reverse();
  let restored = 0;
  const kept = [];
  for (const l of lines) {
    if (l.made) {
      // Only a folder we made, and only when nothing is left in it.
      try {
        rmdirSync(l.made);
      } catch {
        // Something else is in there now; it stays.
      }
      continue;
    }
    // A line whose move never happened: the file is still under its old name.
    if (!existsSync(l.to)) {
      if (!existsSync(l.from)) kept.push({ name: basename(l.to), why: "it isn't there any more" });
      continue;
    }
    try {
      ensureDir(dirname(l.from));
      moveFile(l.to, l.from);
      restored++;
    } catch (e) {
      log("sort undo failed", l.to, String(e));
      kept.push({ name: basename(l.to), why: e.code === "EEXIST" ? "another file has its old name" : "your computer wouldn't let me move it" });
    }
  }
  // Kept when something couldn't go back, so undo can be tried again.
  if (!kept.length) renameSync(undo, join(sortDir(id), `undone-${Date.now()}.jsonl`));
  return { sort: id, restored, kept, folder: scan.folder };
}
