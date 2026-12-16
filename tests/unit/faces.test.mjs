// AC: every reel passes the face check. That check is only as good as the faces it is given, so
// these test how faces are found: flickers dropped, steady faces kept (the speaker's and anyone
// else's), and, where the engine and a test clip are here, the face finder itself.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { engineDetector, sameFace, trackFaces, YUNET_MODEL } from "../../scripts/lib/faces.mjs";
import { resolveHyperframes } from "../../scripts/lib/hf.mjs";
import { pluginPath } from "../../scripts/lib/util.mjs";
import { measureFaces } from "../../scripts/stages/normalise.mjs";

const speaker = (_t, dx = 0) => ({ x: 440 + dx, y: 380, w: 180, h: 180, score: 0.6 });
const at = (t, ...boxes) => ({ t, boxes });

describe("faces", () => {
  it("treats close boxes of about the same size as one face", () => {
    assert.ok(sameFace({ x: 0, y: 0, w: 100, h: 100 }, { x: 30, y: 10, w: 110, h: 110 }));
    assert.ok(!sameFace({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 }), "too far apart");
    assert.ok(!sameFace({ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 300, h: 300 }), "too different in size");
  });

  it("drops a box seen in one frame only, and keeps the speaker", () => {
    const flicker = { x: 600, y: 700, w: 250, h: 250, score: 0.62 };
    const samples = [0, 0.5, 1, 1.5, 2].map((t) => at(t, speaker(t, t * 10)));
    samples[2].boxes.push(flicker);
    const r = trackFaces(samples);
    assert.equal(r.boxes.length, 5);
    assert.ok(r.boxes.every((b) => b.y === 380), "the speaker is the face kept, though the flicker is taller");
    assert.equal(r.others.length, 0);
    assert.equal(r.dropped, 1);
  });

  it("keeps a second steady face as someone else in shot", () => {
    const guest = { x: 100, y: 1200, w: 220, h: 220 };
    const samples = [0, 0.5, 1, 1.5].map((t) => at(t, speaker(t), { ...guest }));
    const r = trackFaces(samples);
    assert.equal(r.boxes.length, 4);
    assert.equal(r.others.length, 4);
    // Both are kept, whichever counts as the speaker: text has to stay clear of both.
    const ys = new Set([...r.boxes, ...r.others].map((b) => b.y));
    assert.deepEqual([...ys].sort((a, b) => a - b), [380, 1200]);
  });

  it("keeps a lone face the finder is sure of, and one where the speaker usually is", () => {
    const sure = { x: 700, y: 900, w: 150, h: 150, score: 0.93 };
    const samples = [0, 0.5, 1, 1.5, 2, 4].map((t) => at(t, speaker(t)));
    samples[1].boxes.push(sure);
    const r = trackFaces(samples);
    assert.equal(r.others.length, 1, "the sure face is kept");
    assert.ok(r.boxes.some((b) => b.t === 4), "the lone speaker box at 4 s is kept: it is where the speaker usually is");
  });

  it("bundles the face model with its licence", () => {
    assert.ok(existsSync(YUNET_MODEL));
    assert.ok(existsSync(pluginPath("models", "yunet", "LICENSE")));
  });

  const engine = resolveHyperframes().source.endsWith(".mjs");
  const clip = pluginPath("tests", "clips", "wikipedians-speak-gautam-john.webm");
  it("finds the engine's face tools", { skip: !engine && "engine not installed here" }, async () => {
    const det = await engineDetector();
    assert.ok(det, "found");
    assert.equal(typeof det.faceBoxes, "function");
    assert.equal(typeof det.loadOpenCv, "function");
  });

  it("finds the speaker's face in a real clip", { skip: (!engine || !existsSync(clip)) && "needs the engine and the test clips" }, async () => {
    const r = await measureFaces(clip, { every: 2, duration: 20, width: 1280, height: 720, workers: 2 });
    assert.equal(r.detector, "yunet");
    assert.ok(r.found >= r.sampled * 0.8, `face in ${r.found} of ${r.sampled} samples`);
    for (const b of r.boxes) assert.ok(b.w > 40 && b.w < 700 && b.x >= 0 && b.x + b.w <= 1280 + 1, JSON.stringify(b));
  });
});
