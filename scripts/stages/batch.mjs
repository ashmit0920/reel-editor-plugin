// Batch: many clips in one look, one after another. Two halves, so Claude's judgement still goes
// into every reel:
//   prepare   copy in, get ready, listen, cut, and a starting plan for every clip
//   (Claude reads each clip's words and writes its plan.json)
//   make      check the plan, lay out, check, make the video, deliver
// One clip failing never stops the rest. All progress is in batch.json and in each reel's own
// folder, so a batch that was interrupted carries on where it stopped.
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { loadLook } from "../lib/look.mjs";
import { inboxClips, initWorkspace, Project, workspaceRoot } from "../lib/project.mjs";
import { ensureDir, log, readJson, round, setLogFile, today, UserError, writeJson } from "../lib/util.mjs";
import { applyCut, computeCuts } from "./cuts.mjs";
import { ingest } from "./ingest.mjs";
import { normalise } from "./normalise.mjs";
import { checkPlan, chooseLook, draftPlan, tweakLook } from "./plan.mjs";
import { qa } from "./qa.mjs";
import { deliver, render } from "./render.mjs";
import { transcribe } from "./transcribe.mjs";

export const MAX_CLIPS = 50;
const batchesDir = () => join(workspaceRoot(), "Projects", "_batches");
const batchFile = (id) => join(batchesDir(), id, "batch.json");

/** The real work, in one object so tests can stand in for the slow parts. */
export const STEPS = { ingest, normalise, transcribe, computeCuts, chooseLook, applyCut, draftPlan, checkPlan, tweakLook, qa, render, deliver };

function load(id) {
  const all = existsSync(batchesDir()) ? readdirSync(batchesDir()).filter((d) => existsSync(batchFile(d))) : [];
  const pick = id || all.sort((a, b) => statSync(batchFile(a)).mtimeMs - statSync(batchFile(b)).mtimeMs).at(-1);
  if (!pick || basename(pick) !== pick || !existsSync(batchFile(pick))) throw new UserError("I couldn't find that batch.", { code: "no_batch" });
  return readJson(batchFile(pick));
}

const save = (b) => writeJson(batchFile(b.id), { ...b, updated: new Date().toISOString() });

/** Queue clips (or every new clip in the Inbox) in one look. Nothing slow happens here. */
export function batchStart(clips, { look, mode = null, endText = null, quality = "final" } = {}) {
  initWorkspace();
  const files = clips.length ? clips.map((c) => resolve(c)) : inboxClips().filter((c) => c.new).map((c) => c.path);
  const unique = [...new Set(files)];
  if (!unique.length) throw new UserError("There are no new clips in your Inbox to work through.", { code: "no_clips" });
  if (unique.length > MAX_CLIPS) throw new UserError(`That's more than ${MAX_CLIPS} clips, so split them into smaller batches.`, { code: "too_many_clips" });
  if (mode && !["tight", "natural", "keep"].includes(mode)) throw new UserError("That edit option isn't available.", { code: "bad_mode" });
  if (!look) throw new UserError("Pick a look for these reels first.", { code: "no_look" });
  const { look: recipe } = loadLook(look);
  ensureDir(batchesDir());
  let id = `${today()}-${look}`;
  for (let i = 2; existsSync(join(batchesDir(), id)); i++) id = `${today()}-${look}-${i}`;
  const b = {
    schema: 1,
    id,
    created: new Date().toISOString(),
    look,
    look_name: recipe.meta.name,
    mode: mode || recipe.pacing?.default_cut_mode || "natural",
    end_text: endText,
    quality,
    clips: unique.map((path, i) => ({ n: i + 1, path, name: basename(path), state: "waiting", project: null })),
  };
  save(b);
  return batchStatus(id);
}

/** Only one run of a batch at a time; a lock left by a run that died is taken over. */
function lock(id) {
  const file = join(batchesDir(), id, "running.lock");
  if (existsSync(file)) {
    const pid = Number(readJson(file, {}).pid);
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = pid !== process.pid;
    } catch (e) {
      alive = e.code === "EPERM";
    }
    if (alive) throw new UserError("That batch is already running.", { code: "batch_running" });
  }
  writeFileSync(file, JSON.stringify({ pid: process.pid }));
  return () => rmSync(file, { force: true });
}

const plain = (e) => (e instanceof UserError ? e.message : "Something went wrong with this clip.");

async function eachClip(id, wants, work, { retry = false } = {}) {
  const b = load(id);
  const unlock = lock(b.id);
  try {
    for (const c of b.clips) {
      // A clip that failed is retried by the half it failed in.
      if (!(wants.includes(c.state) || (retry && c.state === "failed" && wants.includes(c.failed_in)))) continue;
      const started = Date.now();
      try {
        await work(b, c);
        delete c.error;
        delete c.code;
        delete c.failed_in;
      } catch (e) {
        log(`batch clip ${c.n} failed`, e?.stack || String(e), e?.cause?.stack || "");
        c.failed_in = c.state;
        c.state = "failed";
        c.error = plain(e);
        c.code = e?.code ?? null;
      }
      c.seconds = round((c.seconds || 0) + (Date.now() - started) / 1000, 1);
      delete c.now;
      save(b);
    }
  } finally {
    unlock();
  }
  return batchStatus(b.id);
}

/** First half: everything up to a starting plan. */
export async function batchPrepare(id, { retry = false } = {}) {
  return eachClip(id, ["waiting", "preparing"], async (b, c) => {
    c.state = "preparing";
    const step = (now) => {
      c.now = now;
      save(b);
    };
    if (!c.project || !existsSync(join(c.project, "project.json"))) {
      step("copying");
      c.project = (await STEPS.ingest(c.path, { name: basename(c.path, extname(c.path)) })).project;
      save(b);
    }
    const p = Project.open(c.project);
    setLogFile(join(c.project, "logs", "batch.log"));
    const todo = (stage) => !p.stageDone(stage);
    if (todo("normalise")) step("getting ready"), await STEPS.normalise(c.project);
    if (todo("transcribe")) step("listening"), await STEPS.transcribe(c.project);
    if (todo("cuts")) step("finding cuts"), await STEPS.computeCuts(c.project, {});
    if (todo("look")) await STEPS.chooseLook(c.project, b.look);
    if (todo("cut")) step("trimming"), await STEPS.applyCut(c.project, b.mode);
    if (!existsSync(p.file("plan.json"))) {
      await STEPS.draftPlan(c.project, {});
      if (b.end_text !== null) {
        const plan = readJson(p.file("plan.json"));
        plan.end_card = { text: b.end_text, show: Boolean(b.end_text) };
        writeJson(p.file("plan.json"), plan);
        await STEPS.checkPlan(c.project);
      }
    }
    c.state = "prepared";
  }, { retry });
}

/** Second half: from each clip's plan to its finished video. */
export async function batchMake(id, { retry = false } = {}) {
  return eachClip(id, ["prepared", "making"], async (b, c) => {
    if (!c.project || !existsSync(join(c.project, "plan.json"))) throw new UserError("This clip needs preparing first.", { code: "not_prepared" });
    c.state = "making";
    const step = (now) => {
      c.now = now;
      save(b);
    };
    const p = Project.open(c.project);
    setLogFile(join(c.project, "logs", "batch.log"));
    if (!p.stageDone("render")) {
      const plan = await STEPS.checkPlan(c.project);
      if (!plan.ok_plan) throw new UserError("I couldn't put together a plan for this reel.", { code: "plan_failed", hint: plan.problems.join("; ") });
      step("checking the layout");
      let check = await STEPS.qa(c.project);
      if (!check.passed) {
        // What the studio does by hand: slightly smaller captions, then one more check.
        await STEPS.tweakLook(c.project, "smaller-captions");
        c.adjusted = "smaller captions";
        check = await STEPS.qa(c.project);
      }
      if (!check.passed) throw new UserError("Some text kept landing over your face, so I held the video back.", { code: "qa_failed" });
      step("making the video");
      const v = await STEPS.render(c.project, { quality: b.quality });
      c.duration = v.duration;
    }
    step("saving");
    const d = await STEPS.deliver(c.project);
    c.files = d.files;
    c.original_intact = d.original_intact;
    c.state = "done";
  }, { retry });
}

/** Leaves clips out of a batch by number. What was already prepared stays, as a reel of its own. */
export function batchSkip(id, numbers) {
  const b = load(id);
  const unlock = lock(b.id);
  try {
    for (const c of b.clips) if (numbers.map(Number).includes(c.n) && c.state !== "done") c.state = "skipped";
    save(b);
  } finally {
    unlock();
  }
  return batchStatus(b.id);
}

/** Where a batch is: counts, and one line per clip. */
export function batchStatus(id) {
  const b = load(id);
  const counts = {};
  for (const c of b.clips) counts[c.state] = (counts[c.state] || 0) + 1;
  const drafts = b.clips.filter((c) => c.state === "prepared" && c.project && readJson(join(c.project, "plan.json"), {}).drafted_by === "rules").map((c) => c.n);
  const next = b.clips.some((c) => ["waiting", "preparing"].includes(c.state)) ? "prepare" : b.clips.some((c) => ["prepared", "making"].includes(c.state)) ? "make" : null;
  return {
    batch: b.id,
    look: b.look,
    look_name: b.look_name,
    mode: b.mode,
    total: b.clips.length,
    counts,
    next,
    finished: next === null,
    plans_to_write: drafts,
    clips: b.clips.map(({ n, name, state, now, project, error, code, duration, seconds, files, adjusted }) => ({ n, name, state, ...(now ? { now } : {}), project, ...(error ? { error, code } : {}), ...(duration ? { duration } : {}), ...(seconds ? { seconds } : {}), ...(files ? { files } : {}), ...(adjusted ? { adjusted } : {}) })),
  };
}

/** One entry point for the command line: batch <start|prepare|skip|make|status> … */
export function batch([action, ...rest], opts) {
  if (action === "start") return batchStart(rest, opts);
  if (action === "prepare") return batchPrepare(rest[0], opts);
  if (action === "make") return batchMake(rest[0], opts);
  if (action === "skip") return batchSkip(rest[0], rest.slice(1));
  if (!action || action === "status") return batchStatus(rest[0]);
  throw new UserError("I don't know that batch step.", { code: "unknown_step", hint: "start, prepare, skip, make, status" });
}
