// Workspace and per-reel project folders. Every stage reads and writes plain files here,
// so any step can be resumed or re-run.
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { ensureDir, readJson, writeJson, UserError } from "./util.mjs";

export const STAGES = ["ingest", "normalise", "transcribe", "cuts", "cut", "look", "plan", "compose", "qa", "render", "deliver"];

export function workspaceRoot() {
  return process.env.REEL_STUDIO_HOME || join(homedir(), "Reel Studio");
}

export const WORKSPACE_FOLDERS = ["Inbox", "Projects", "Portfolio", "Looks", "Exports"];

export function initWorkspace(root = workspaceRoot()) {
  for (const f of WORKSPACE_FOLDERS) ensureDir(join(root, f));
  return root;
}

export const VIDEO_EXT = new Set([".mov", ".mp4", ".m4v", ".webm", ".mkv", ".avi", ".3gp", ".mts", ".hevc"]);

/** New clips in Inbox/ that no project was made from yet. */
export function inboxClips(root = workspaceRoot()) {
  const inbox = join(root, "Inbox");
  if (!existsSync(inbox)) return [];
  const used = new Set();
  const projects = join(root, "Projects");
  if (existsSync(projects)) {
    for (const p of readdirSync(projects)) {
      const pj = join(projects, p, "project.json");
      if (existsSync(pj)) {
        const meta = readJson(pj);
        if (meta.original?.path) used.add(resolve(meta.original.path));
      }
    }
  }
  return readdirSync(inbox)
    .filter((f) => !f.startsWith(".") && VIDEO_EXT.has(f.slice(f.lastIndexOf(".")).toLowerCase()))
    .map((f) => join(inbox, f))
    .filter((f) => statSync(f).isFile())
    .map((f) => ({ path: f, name: basename(f), new: !used.has(resolve(f)), modified: statSync(f).mtime.toISOString() }));
}

export class Project {
  constructor(dir) {
    this.dir = resolve(dir);
  }

  static open(dir) {
    const p = new Project(dir);
    if (!existsSync(p.file("project.json"))) {
      throw new UserError("I couldn't find that reel's folder.", { code: "no_project" });
    }
    return p;
  }

  file(...parts) {
    return join(this.dir, ...parts);
  }

  get meta() {
    return readJson(this.file("project.json"));
  }

  update(patch) {
    const meta = existsSync(this.file("project.json")) ? this.meta : {};
    const next = deepMerge(meta, patch);
    writeJson(this.file("project.json"), next);
    return next;
  }

  markStage(stage, info = {}) {
    return this.update({ stages: { [stage]: { done: true, at: new Date().toISOString(), ...info } } });
  }

  invalidateFrom(stage) {
    const meta = this.meta;
    const idx = STAGES.indexOf(stage);
    for (const s of STAGES.slice(idx)) {
      if (meta.stages?.[s]) meta.stages[s].done = false;
    }
    writeJson(this.file("project.json"), meta);
  }

  stageDone(stage) {
    return Boolean(this.meta.stages?.[stage]?.done);
  }

  /** The first stage that has not been completed. */
  nextStage() {
    return STAGES.find((s) => !this.stageDone(s)) ?? null;
  }
}

function deepMerge(a, b) {
  if (Array.isArray(b) || typeof b !== "object" || b === null) return b;
  const out = { ...(a && typeof a === "object" && !Array.isArray(a) ? a : {}) };
  for (const [k, v] of Object.entries(b)) out[k] = deepMerge(out[k], v);
  return out;
}
