#!/usr/bin/env node
// Reel Studio command line. Skills call this; people never need to.
//   node scripts/rs.mjs <command> [args] [--project <dir>]
// Every command prints one JSON object on stdout: { ok: true, ... } or
// { ok: false, error: "<one plain sentence>", try_again: true }. Details go to <project>/logs/.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { inboxClips, initWorkspace, Project, STAGES, workspaceRoot } from "./lib/project.mjs";
import { log, pluginPath, setLogFile, UserError } from "./lib/util.mjs";

const COMMANDS = {
  "init-workspace": async () => ({ workspace: initWorkspace() }),
  inbox: async () => ({ workspace: workspaceRoot(), clips: inboxClips() }),
  sample: async () => addSample(),
  doctor: async (o) => (await import("./stages/doctor.mjs")).doctor({ render: Boolean(o.values["test-render"]) }),
  setup: async (o) => (await import("./stages/setup.mjs")).setup(need(o.positionals[0], "a setup step"), { force: Boolean(o.values.force) }),
  ingest: async (o) => (await import("./stages/ingest.mjs")).ingest(need(o.positionals[0], "a clip to ingest"), { name: o.values.name }),
  normalise: async (o) => (await import("./stages/normalise.mjs")).normalise(projectDir(o)),
  transcribe: async (o) => (await import("./stages/transcribe.mjs")).transcribe(projectDir(o)),
  cuts: async (o) => {
    const { computeCuts } = await import("./stages/cuts.mjs");
    const judgement = o.values.judgement ? JSON.parse(o.values.judgement) : {};
    return computeCuts(projectDir(o), judgement);
  },
  cut: async (o) => (await import("./stages/cuts.mjs")).applyCut(projectDir(o), o.values.mode || "natural"),
  looks: async () => (await import("./lib/look.mjs")).listLooks(),
  "look-previews": async (o) => (await import("./stages/look-previews.mjs")).lookPreviews(projectDir(o)),
  look: async (o) => (await import("./stages/plan.mjs")).chooseLook(projectDir(o), need(o.positionals[0] || o.values.look, "a look name")),
  words: async (o) => (await import("./stages/plan.mjs")).wordsView(projectDir(o)),
  study: async (o) => (await import("./stages/builder.mjs")).study(o.positionals),
  "look-options": async () => (await import("./stages/builder.mjs")).builderOptions(),
  "make-look": async (o) => {
    const spec = jsonOf(o, "spec");
    return (await import("./stages/builder.mjs")).makeLook(need(spec, "a description of the look"));
  },
  "save-look": async (o) => (await import("./stages/looks.mjs")).saveLook(projectDir(o), need(o.values.name || o.positionals[0], "a name for the look")),
  tweak: async (o) => (await import("./stages/plan.mjs")).tweakLook(projectDir(o), need(o.positionals[0], "a change to make")),
  plan: async (o) => {
    const m = await import("./stages/plan.mjs");
    if (o.values.draft) return m.draftPlan(projectDir(o), { force: Boolean(o.values.force) });
    return m.checkPlan(projectDir(o));
  },
  compose: async (o) => (await import("./stages/compose.mjs")).compose(projectDir(o)),
  preview: async (o) => (await import("./stages/preview.mjs")).preview(projectDir(o)),
  qa: async (o) => (await import("./stages/qa.mjs")).qa(projectDir(o), { fix: !o.values["no-fix"] }),
  render: async (o) => (await import("./stages/render.mjs")).render(projectDir(o), { quality: o.values.quality || "final" }),
  deliver: async (o) => (await import("./stages/render.mjs")).deliver(projectDir(o)),
  auto: async (o) => (await import("./stages/auto.mjs")).auto(need(o.positionals[0], "a clip"), {
    look: o.values.look || "linen",
    mode: o.values.mode || null,
    name: o.values.name,
    quality: o.values.quality || "final",
  }),
  batch: async (o) => (await import("./stages/batch.mjs")).batch(o.positionals, {
    look: o.values.look,
    mode: o.values.mode || null,
    endText: o.values["end-text"] ?? null,
    quality: o.values.quality || "final",
    retry: Boolean(o.values.retry),
  }),
  effects: async (o) => {
    const { listEffects, effectSummary, EFFECT_GROUPS } = await import("./lib/effects.mjs");
    const group = o.positionals[0];
    const id = String(group || "").replace(/^use effect:\s*/i, "");
    const all = listEffects();
    const found = !group ? all : all.filter((e) => e.group === id || e.id === id);
    if (!found.length) throw new UserError("I don't know that effect.", { code: "no_effect", hint: `groups: ${EFFECT_GROUPS.map((g) => g.id).join(", ")}` });
    return { board: pluginPath("effects", "board.html"), effects: found.map(effectSummary) };
  },
  "sort-scan": async (o) => (await import("./stages/sorter.mjs")).sortScan(need(o.positionals[0], "a folder to sort"), { deep: Boolean(o.values.deep), folders: o.values.folders ? o.values.folders.split(",") : null }),
  "sort-plan": async (o) => (await import("./stages/sorter.mjs")).sortPlan(need(o.positionals[0], "a sorting job"), jsonOf(o, "spec") ?? []),
  "sort-apply": async (o) => (await import("./stages/sorter.mjs")).sortApply(need(o.positionals[0], "a sorting job"), { confirm: o.values.confirm }),
  "sort-undo": async (o) => (await import("./stages/sorter.mjs")).sortUndo(need(o.positionals[0], "a sorting job")),
  review: async (o) => (await import("./stages/review.mjs")).review(projectDir(o)),
  studio: async (o) => (await import("./stages/studio.mjs")).studio(o.positionals[0] || "start"),
  "next-action": async () => (await import("./stages/studio.mjs")).takeNextAction(),
  open: async (o) => {
    const target = need(o.positionals[0], "a file or folder to open");
    if (!existsSync(target)) throw new UserError("I couldn't find that file.", { code: "not_found" });
    const [cmd, args] = process.platform === "darwin" ? ["open", [target]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", target]] : ["xdg-open", [target]];
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return { opened: target };
  },
  status: async (o) => {
    const p = Project.open(projectDir(o));
    const meta = p.meta;
    return { project: p.dir, next: p.nextStage(), stages: Object.fromEntries(STAGES.map((s) => [s, Boolean(meta.stages?.[s]?.done)])), look: meta.look ?? null, cut_mode: meta.cut_mode ?? null };
  },
};

/** Put the sample clip in the Inbox (never over a file that is already there). */
function addSample() {
  const root = initWorkspace();
  const target = join(root, "Inbox", "Sample clip.mp4");
  const added = !existsSync(target);
  if (added) copyFileSync(pluginPath("samples", "sample-clip.mp4"), target);
  return { workspace: root, clip: target, added };
}

/** JSON given on the command line or in a file: --spec '…' or --spec-file <path>. */
function jsonOf(o, name) {
  const file = o.values[`${name}-file`];
  return o.values[name] ? JSON.parse(o.values[name]) : file ? JSON.parse(readFileSync(file, "utf8")) : null;
}

function need(v, what) {
  if (!v) throw new UserError(`I need ${what}.`, { code: "missing_arg" });
  return v;
}

function projectDir(o) {
  const dir = o.values.project || process.env.REEL_STUDIO_PROJECT;
  if (!dir) throw new UserError("I need to know which reel you mean.", { code: "missing_project" });
  return dir;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const o = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      project: { type: "string", short: "p" },
      mode: { type: "string" },
      look: { type: "string" },
      name: { type: "string" },
      quality: { type: "string" },
      judgement: { type: "string" },
      spec: { type: "string" },
      "spec-file": { type: "string" },
      "end-text": { type: "string" },
      folders: { type: "string" },
      confirm: { type: "string" },
      deep: { type: "boolean" },
      retry: { type: "boolean" },
      draft: { type: "boolean" },
      force: { type: "boolean" },
      "no-fix": { type: "boolean" },
      "test-render": { type: "boolean" },
    },
  });
  if (!command || !COMMANDS[command]) {
    print({ ok: false, error: `Unknown command. Try one of: ${Object.keys(COMMANDS).join(", ")}` });
    process.exitCode = 2;
    return;
  }
  // Logs go with the reel when there is one, otherwise to ~/.reel-studio/logs (setup, checks).
  if (o.values.project && existsSync(join(o.values.project, "logs"))) setLogFile(join(o.values.project, "logs", `${command}.log`));
  else setLogFile(join(process.env.REEL_STUDIO_STATE || join(homedir(), ".reel-studio"), "logs", `${command}.log`));
  const started = Date.now();
  try {
    const result = await COMMANDS[command](o);
    if (result?.project && !o.values.project) setLogFile(join(result.project, "logs", `${command}.log`));
    log(`${command} done in ${Date.now() - started} ms`);
    print({ ok: true, command, seconds: Math.round((Date.now() - started) / 100) / 10, ...result });
  } catch (err) {
    log(`${command} failed:`, err?.stack || String(err), err?.cause?.stack || "");
    const plain = err instanceof UserError ? err.message : "Something went wrong on my side while making your reel.";
    print({ ok: false, command, error: plain, ...(err?.hint ? { hint: err.hint } : {}), ...(err?.code ? { code: err.code } : {}), try_again: true });
    if (process.env.REEL_STUDIO_VERBOSE) console.error(err);
    process.exitCode = 1;
  }
}

function print(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}

main();
