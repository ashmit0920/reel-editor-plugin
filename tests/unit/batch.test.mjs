// AC (M5, F13): a batch of 10 clips in one look, consistent output; one failure doesn't stop the
// rest; an interrupted batch carries on.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { batchMake, batchPrepare, batchSkip, batchStart, batchStatus, STEPS } from "../../scripts/stages/batch.mjs";
import { uniqueSlug } from "../../scripts/stages/ingest.mjs";
import { Project } from "../../scripts/lib/project.mjs";
import { UserError } from "../../scripts/lib/util.mjs";
import { tempDir } from "./helpers.mjs";

describe("batch", () => {
  const real = { ...STEPS };
  const old = process.env.REEL_STUDIO_HOME;
  let calls;
  let failOn;
  let home;
  beforeEach(() => {
    home = process.env.REEL_STUDIO_HOME = tempDir().dir;
    mkdirSync(join(home, "Inbox"), { recursive: true });
    for (let i = 1; i <= 10; i++) writeFileSync(join(home, "Inbox", `clip ${i}.mp4`), "x");
    calls = [];
    failOn = () => false;
    const step = (name, stage, fn = () => ({})) => async (dir, ...rest) => {
      calls.push([name, dir, ...rest]);
      if (failOn(name, dir)) throw new UserError("That clip has no sound, so there's nothing to caption.", { code: "no_audio" });
      const out = fn(dir, ...rest);
      if (stage) Project.open(dir).markStage(stage);
      return out;
    };
    Object.assign(STEPS, {
      ingest: async (path, { name }) => {
        const dir = join(home, "Projects", name.replace(/ /g, "-"));
        mkdirSync(join(dir, "logs"), { recursive: true });
        writeFileSync(join(dir, "project.json"), JSON.stringify({ slug: name, original: { path }, stages: {} }));
        return { project: dir };
      },
      normalise: step("normalise", "normalise"),
      transcribe: step("transcribe", "transcribe"),
      computeCuts: step("cuts", "cuts"),
      chooseLook: step("look", "look"),
      applyCut: step("cut", "cut"),
      draftPlan: step("draft", null, (dir) => writeFileSync(join(dir, "plan.json"), JSON.stringify({ drafted_by: "rules", end_card: {} }))),
      checkPlan: step("plan", "plan", () => ({ ok_plan: true, problems: [] })),
      tweakLook: step("tweak"),
      qa: step("qa", "qa", () => ({ passed: true })),
      render: step("render", "render", () => ({ duration: 12 })),
      deliver: step("deliver", "deliver", () => ({ files: ["a.mp4"], original_intact: true })),
    });
  });
  after(() => {
    Object.assign(STEPS, real);
    if (old === undefined) delete process.env.REEL_STUDIO_HOME;
    else process.env.REEL_STUDIO_HOME = old;
  });

  it("makes 10 clips, all in the same look, cut and ending", async () => {
    const b = batchStart([], { look: "sticker", endText: "see you Friday" });
    assert.equal(b.total, 10);
    assert.equal(b.next, "prepare");
    const p = await batchPrepare(b.batch);
    assert.equal(p.next, "make");
    assert.equal(p.plans_to_write.length, 10, "Claude is told which plans are still drafts");
    const m = await batchMake(b.batch);
    assert.equal(m.counts.done, 10);
    assert.ok(m.finished);
    assert.equal(new Set(calls.filter((c) => c[0] === "look").map((c) => c[2])).size, 1);
    assert.equal(new Set(calls.filter((c) => c[0] === "cut").map((c) => c[2])).size, 1);
    for (const c of m.clips) assert.equal(JSON.parse(readFileSync(join(c.project, "plan.json"))).end_card.text, "see you Friday");
  });

  it("carries on past a clip that fails, says why, and retries only that one", async () => {
    failOn = (name, dir) => name === "transcribe" && dir.endsWith("clip-4");
    const b = batchStart([], { look: "linen" });
    const p = await batchPrepare(b.batch);
    assert.deepEqual([p.counts.prepared, p.counts.failed], [9, 1]);
    assert.match(p.clips.find((c) => c.state === "failed").error, /no sound/);
    assert.equal((await batchMake(b.batch)).counts.done, 9);
    failOn = () => false;
    calls = [];
    await batchMake(b.batch, { retry: true });
    assert.equal(calls.length, 0, "a clip that failed getting ready isn't sent to be made");
    await batchPrepare(b.batch, { retry: true });
    assert.deepEqual([...new Set(calls.map((c) => c[1]))].length, 1);
    assert.ok(!calls.some((c) => c[0] === "normalise"), "finished steps aren't repeated");
    assert.equal((await batchMake(b.batch)).counts.done, 10);
  });

  it("carries on after being stopped half way, keeping Claude's plans", async () => {
    const b = batchStart([join(home, "Inbox", "clip 1.mp4"), join(home, "Inbox", "clip 2.mp4")], { look: "linen" });
    await batchPrepare(b.batch);
    const f = join(home, "Projects", "_batches", b.batch, "batch.json");
    const state = JSON.parse(readFileSync(f));
    state.clips[1].state = "preparing";
    writeFileSync(f, JSON.stringify(state));
    writeFileSync(join(state.clips[1].project, "plan.json"), JSON.stringify({ drafted_by: "claude", hook: { text: "mine" } }));
    writeFileSync(join(home, "Projects", "_batches", b.batch, "running.lock"), JSON.stringify({ pid: 999999999 }));
    calls = [];
    const p = await batchPrepare(b.batch);
    assert.equal(p.counts.prepared, 2);
    assert.equal(calls.length, 0);
    assert.deepEqual(p.plans_to_write, [1]);
    assert.ok(!existsSync(join(home, "Projects", "_batches", b.batch, "running.lock")));
  });

  it("makes captions smaller once when text won't clear the face, then holds the video back", async () => {
    let n = 0;
    STEPS.qa = async () => ({ passed: ++n > 1 });
    const b = batchStart([join(home, "Inbox", "clip 1.mp4")], { look: "linen" });
    await batchPrepare(b.batch);
    assert.equal((await batchMake(b.batch)).clips[0].adjusted, "smaller captions");
    STEPS.qa = async () => ({ passed: false });
    const c = batchStart([join(home, "Inbox", "clip 2.mp4")], { look: "linen" });
    await batchPrepare(c.batch);
    assert.equal((await batchMake(c.batch)).clips[0].code, "qa_failed");
  });

  it("leaves out the clips the person doesn't want", async () => {
    const b = batchStart([], { look: "linen" });
    await batchPrepare(b.batch);
    batchSkip(b.batch, ["2", "5"]);
    const m = await batchMake(b.batch);
    assert.deepEqual(m.counts, { done: 8, skipped: 2 });
    assert.ok(m.finished);
  });

  it("refuses an empty, unknown or already running batch in plain words", async () => {
    assert.throws(() => batchStatus("../x"), { code: "no_batch" });
    assert.throws(() => batchStart([], {}), { code: "no_look" });
    const b = batchStart([], { look: "linen" });
    writeFileSync(join(home, "Projects", "_batches", b.batch, "running.lock"), JSON.stringify({ pid: process.ppid }));
    await assert.rejects(batchPrepare(b.batch), { code: "batch_running" });
    process.env.REEL_STUDIO_HOME = tempDir().dir;
    assert.throws(() => batchStart([], { look: "linen" }), { code: "no_clips" });
  });

  it("never lets two reels share a file name in Exports", () => {
    const dir = tempDir().dir;
    mkdirSync(join(dir, "2026-01-01-img-1"));
    mkdirSync(join(dir, "2026-02-02-img-1-2"));
    assert.equal(uniqueSlug(dir, "img-1"), "img-1-3");
    assert.equal(uniqueSlug(dir, "other"), "other");
  });
});
