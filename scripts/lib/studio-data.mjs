// What the studio page shows, read from the plain files in the workspace, and the short list of
// things its buttons may ask for. The page never runs anything: a button leaves a note
// (next-action.json) that Claude reads.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { loadEffect } from "./effects.mjs";
import { listLooks, TWEAKS } from "./look.mjs";
import { inboxClips, STAGES, workspaceRoot } from "./project.mjs";
import { pluginPath, readJson } from "./util.mjs";

const projectsDir = () => join(workspaceRoot(), "Projects");
export const actionFile = () => join(workspaceRoot(), "next-action.json");

/** A reel's folder from the id the page sends, or null: only real reels, never a path. */
export function reelDir(id) {
  if (typeof id !== "string" || !id || basename(id) !== id || id.startsWith(".") || /[\\/\0]/.test(id)) return null;
  const dir = join(projectsDir(), id);
  return existsSync(join(dir, "project.json")) ? dir : null;
}

const safe = (fn, fallback = null) => {
  try {
    return fn();
  } catch {
    // A half-written or damaged file: the page shows what it can.
    return fallback;
  }
};
const titleOf = (slug) => String(slug || "reel").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

const STEP_NAMES = [
  ["Getting your clip ready", ["ingest", "normalise"]],
  ["Listening to what you said", ["transcribe"]],
  ["Finding cuts", ["cuts"]],
  ["Picking a look", ["look"]],
  ["Trimming", ["cut"]],
  ["Planning", ["plan"]],
  ["Laying it out", ["compose"]],
  ["Checking the layout", ["qa"]],
  ["Making your video", ["render"]],
  ["Saving it", ["deliver"]],
];

/** Steps for the page. The first unfinished one is where the reel is now. */
export function stepsOf(stages = {}) {
  let now = false;
  return STEP_NAMES.map(([name, ids]) => {
    const done = ids.every((s) => stages[s]?.done) && !now;
    const state = done ? "done" : now ? "later" : "now";
    if (!done) now = true;
    return { name, state };
  });
}

export function listReels() {
  const dir = projectsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => reelDir(id)).map((id) => safe(() => {
    const meta = readJson(join(dir, id, "project.json"));
    const finished = Boolean(meta.stages?.deliver?.done);
    const video = videoOf(join(dir, id), meta);
    return { id, title: titleOf(meta.slug), created: meta.created, look: meta.look ?? null, finished, video: Boolean(video), cover: Boolean(coverOf(join(dir, id), meta)), duration: meta.render?.duration ?? meta.edit?.duration ?? meta.proxy?.duration ?? meta.probe?.duration ?? null, step: finished ? "Finished" : stepsOf(meta.stages).find((s) => s.state === "now")?.name ?? "Finished" };
  })).filter(Boolean).sort((a, b) => String(b.created).localeCompare(String(a.created)));
}

// Finished files are found inside the reel's own folder, whatever project.json says.
const exported = (dir, meta, suffix) => {
  const f = join(dir, "exports", `${basename(String(meta.slug || ""))}${suffix}`);
  return existsSync(f) ? f : null;
};
const videoOf = (dir, meta) => exported(dir, meta, ".mp4");
const coverOf = (dir, meta) => exported(dir, meta, "-cover.jpg");

const REASONS = { lead: "quiet start", tail: "quiet ending", pause: "long pause", filler: "um or uh", retake: "said again", restart: "false start", stutter: "repeated word", tangent: "off topic" };

export function reelDetail(id) {
  const dir = reelDir(id);
  if (!dir) return null;
  const read = (f, d = null) => safe(() => readJson(join(dir, f), d), d);
  const meta = read("project.json", {});
  const cuts = read("cuts.json");
  const plan = read("plan.json");
  const edl = read("edl.json");
  const words = new Map((edl?.words || []).map((w) => [w.id, w]));
  const has = (f) => existsSync(join(dir, f));
  const looks = listLooks().looks;
  return {
    id,
    title: titleOf(meta.slug),
    look: looks.find((l) => l.id === meta.look)?.name ?? meta.look ?? null,
    look_id: meta.look ?? null,
    cut_mode: meta.cut_mode ?? null,
    steps: stepsOf(meta.stages),
    finished: Boolean(meta.stages?.deliver?.done),
    video: videoOf(dir, meta) ? { duration: meta.render?.duration ?? null, stamp: statSync(videoOf(dir, meta)).mtimeMs } : null,
    cuts: cuts?.modes ? Object.values(cuts.modes).map((m) => ({ mode: m.mode, label: m.label, before: m.summary.before_s, after: m.summary.after_s, cuts: m.cuts.map((c) => ({ start: c.start, end: c.end, why: REASONS[c.reason] ?? c.note ?? String(c.reason).replace(/[-_]/g, " ") })) })) : null,
    plan: plan ? {
      hook: plan.hook?.show ? plan.hook.text : null,
      titles: (plan.titles || []).map((t) => ({ at: words.get(t.at)?.start ?? 0, text: t.text })),
      highlights: (plan.highlights || []).map((w) => words.get(w)?.text?.replace(/[.,!?;:]/g, "")).filter(Boolean),
      effects: (plan.effects || []).map((x) => ({ name: loadEffect(x.id)?.name ?? x.id, text: x.text ? x.text.replace(/\s*\|\s*/g, ", ") : null, at: x.at ? words.get(x.at)?.start ?? null : null })),
      zooms: (plan.zooms || []).length,
      music: Boolean(plan.music),
      ending: plan.end_card?.show ? plan.end_card.text : null,
      post: plan.post_caption ?? null,
    } : null,
    stills: ["opening", "middle", "ending"].filter((s) => has(`preview/${s}.png`)),
    looks: looks.filter((l) => has(`previews/${l.id}.jpg`)).map((l) => ({ id: l.id, name: l.name, mood: l.mood })),
  };
}

export function batches() {
  const dir = join(projectsDir(), "_batches");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((id) => safe(() => readJson(join(dir, id, "batch.json")))).filter(Boolean)
    .sort((a, b) => String(b.created).localeCompare(String(a.created))).slice(0, 3)
    .map((b) => ({ id: b.id, look: b.look_name, clips: b.clips.map((c) => ({ name: c.name, state: c.state, now: c.now ?? null, error: c.error ?? null, reel: c.project ? basename(c.project) : null })) }));
}

export function homeState() {
  return { inbox: inboxClips().filter((c) => c.new).map((c) => c.name), reels: listReels(), batches: batches(), pending: existsSync(actionFile()) };
}

/** The file behind a picture or video the page may show, by name; null for anything else. */
export function mediaFile(id, name) {
  const dir = reelDir(id);
  if (!dir) return null;
  const meta = safe(() => readJson(join(dir, "project.json")), {});
  if (name === "video") return videoOf(dir, meta);
  if (name === "cover") return coverOf(dir, meta);
  const still = String(name).match(/^still-(opening|middle|ending)$/);
  const look = String(name).match(/^look-([a-z0-9-]+)$/);
  const file = still ? join(dir, "preview", `${still[1]}.png`) : look ? join(dir, "previews", `${look[1]}.jpg`) : null;
  return file && existsSync(file) ? file : null;
}

export const HELP_PAGES = { "install-mac": "Set up on a Mac", "install-windows": "Set up on Windows", features: "What it can do", faq: "Questions", troubleshooting: "Fixing problems" };
export const helpText = (page) => (HELP_PAGES[page] ? readFileSync(pluginPath("docs", "user", `${page}.md`), "utf8") : null);

// ---- Buttons -------------------------------------------------------------------------------
const CHANGES = { shorter: "make it shorter", "no-music": "turn the music off", ...Object.fromEntries(Object.keys(TWEAKS).map((t) => [t, t.replace(/-/g, " ")])) };

/**
 * One button press as a note for Claude: checked against a fixed list, with the sentence the
 * person can paste instead. Null when it isn't something the page offers.
 */
export function makeAction(body) {
  const { kind } = body || {};
  const reel = body?.reel ? reelDir(body.reel) : null;
  if (body?.reel && !reel) return null;
  const title = reel ? titleOf(readJson(join(reel, "project.json")).slug) : null;
  const act = (say, more = {}) => ({ schema: 1, kind, ...(reel ? { project: reel } : {}), ...more, say, at: new Date().toISOString() });
  switch (kind) {
    case "make-reel": {
      const clip = inboxClips().find((c) => c.name === body.clip);
      return clip ? act(`Make a reel from ${clip.name}`, { clip: clip.path }) : null;
    }
    case "make-batch":
      return inboxClips().some((c) => c.new) ? act("Make reels from all my new clips in one look") : null;
    case "continue":
      return reel ? act(`Carry on with the reel "${title}"`) : null;
    case "pick-look": {
      const look = listLooks().looks.find((l) => l.id === body.look);
      return reel && look ? act(`Use the ${look.name} look for "${title}"`, { look: look.id }) : null;
    }
    case "pick-cut": {
      const label = { tight: "Tight", natural: "Natural", keep: "Keep everything" }[body.mode];
      return reel && label ? act(`Cut "${title}": ${label}`, { mode: body.mode }) : null;
    }
    case "approve-plan":
      return reel ? act(`The plan for "${title}" looks good, make the video`) : null;
    case "change":
      return reel && Object.hasOwn(CHANGES, body.change) ? act(`Change "${title}": ${CHANGES[body.change]}`, { change: body.change }) : null;
    case "save-look":
      return reel ? act(`Save the look of "${title}" as my own`) : null;
    case "use-effect": {
      const e = loadEffect(body.effect);
      return e ? act(`${reel ? `In "${title}", ` : ""}use effect: ${e.id}`, { effect: e.id }) : null;
    }
    default:
      return null;
  }
}
