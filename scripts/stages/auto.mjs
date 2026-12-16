// The whole pipeline without stopping: clip in, finished reel out. Used by the end-to-end tests
// and for timing. The plan is the rules-based draft (no Claude judgement), and cuts are the
// automatic ones, so this is the floor of what Reel Studio makes, not the usual result.
import { applyCut, computeCuts } from "./cuts.mjs";
import { ingest } from "./ingest.mjs";
import { normalise } from "./normalise.mjs";
import { chooseLook, draftPlan } from "./plan.mjs";
import { qa } from "./qa.mjs";
import { deliver, render } from "./render.mjs";
import { transcribe } from "./transcribe.mjs";
import { join } from "node:path";
import { readJson, setLogFile, UserError } from "../lib/util.mjs";

export async function auto(clip, { look = "linen", mode = null, name, quality = "final", judgement = {} } = {}) {
  const timings = {};
  const step = async (label, fn) => {
    const t0 = Date.now();
    const out = await fn();
    timings[label] = Math.round((Date.now() - t0) / 100) / 10;
    return out;
  };
  const { project } = await step("ingest", () => ingest(clip, { name }));
  setLogFile(join(project, "logs", "auto.log"));
  await step("normalise", () => normalise(project));
  await step("transcribe", () => transcribe(project));
  await step("cuts", () => computeCuts(project, judgement));
  // The look first, as in the studio: it carries the pace, and so the cut to use by default.
  await step("look", () => chooseLook(project, look));
  const chosen = mode || readJson(join(project, "look.json")).pacing?.default_cut_mode || "natural";
  await step("cut", () => applyCut(project, chosen));
  const plan = await step("plan", () => draftPlan(project, { force: true }));
  if (!plan.ok_plan) throw new UserError("I couldn't put together a plan for this reel.", { code: "plan_failed", hint: plan.problems.join("; ") });
  const check = await step("qa", () => qa(project));
  if (!check.passed) throw new UserError("Some text kept landing over your face, so I held the video back.", { code: "qa_failed", hint: JSON.stringify(check.failing).slice(0, 400) });
  const video = await step("render", () => render(project, { quality }));
  const delivered = await step("deliver", () => deliver(project));
  const total = Math.round(Object.values(timings).reduce((a, b) => a + b, 0) * 10) / 10;
  return { project, look, cut: chosen, video: video.video, duration: video.duration, files: delivered.files, original_intact: delivered.original_intact, qa: { checked: check.checked, rounds: check.rounds }, timings, total_seconds: total };
}
