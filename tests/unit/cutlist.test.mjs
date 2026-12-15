// Cut maths: what each choice removes, Claude's additions, frame alignment and the time map.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCuts, detectRemovals, MODES, retakeCandidates } from "../../scripts/lib/cutlist.mjs";
import { TimeMap } from "../../scripts/lib/timemap.mjs";

// "So um I think, you know, the the idea is great. [long pause] Like many people said it works."
const W = [
  ["So", 0.5, 0.7], ["um", 0.8, 1.1], ["I", 1.3, 1.4], ["think,", 1.4, 1.7], ["you", 1.8, 1.9], ["know,", 1.9, 2.1],
  ["the", 2.3, 2.4], ["the", 2.5, 2.6], ["idea", 2.6, 2.9], ["is", 2.9, 3.0], ["great.", 3.0, 3.4],
  ["Like", 5.2, 5.4], ["many", 5.4, 5.6], ["people", 5.6, 5.9], ["said", 5.9, 6.1], ["it", 6.1, 6.2], ["works.", 6.2, 6.6],
].map(([text, start, end], i) => ({ id: `w${i}`, text, start, end }));
const D = 8;
const energy = { hop_ms: 10, db: Array.from({ length: D * 100 }, (_, i) => (W.some((w) => i / 100 >= w.start && i / 100 < w.end) ? -20 : -70)) };

describe("cut list", () => {
  it("keeps everything in Keep everything", () => {
    const r = buildCuts(W, energy, D, "keep");
    assert.equal(r.cuts.length, 0);
    assert.equal(r.summary.after_s, D);
  });

  it("removes um, the filler 'you know' and the stutter, but keeps 'Like many people said'", () => {
    const removed = detectRemovals(W, MODES.tight);
    for (const id of ["w1", "w4", "w5"]) assert.ok(removed.has(id), `${id} kept`);
    assert.ok(removed.has("w6") || removed.has("w7"), "stutter kept");
    assert.ok(!removed.has("w11"), "'Like many people said' was cut");
  });

  it("shortens long pauses: Tight more than Natural", () => {
    const tight = buildCuts(W, energy, D, "tight");
    const natural = buildCuts(W, energy, D, "natural");
    assert.ok(tight.summary.after_s < natural.summary.after_s);
    assert.ok(natural.summary.after_s < D);
    assert.ok(natural.cuts.some((c) => c.reason === "pause"));
    assert.ok(natural.cuts.some((c) => c.reason === "lead") && natural.cuts.some((c) => c.reason === "tail"));
  });

  it("applies Claude's extra cuts and restores", () => {
    const r = buildCuts(W, energy, D, "natural", { extra: [{ from: "w0", to: "w0", reason: "false-start" }], restore: ["w4", "w5"] });
    assert.ok(r.summary.words_removed.includes("w0"));
    assert.ok(!r.summary.words_removed.includes("w4") && !r.summary.words_removed.includes("w5"));
  });

  it("produces whole-frame, back-to-back segments that add up", () => {
    for (const mode of ["tight", "natural"]) {
      const r = buildCuts(W, energy, D, mode, { fps: 30 });
      let out = 0;
      for (const s of r.segments) {
        for (const t of [s.src_start, s.src_end]) assert.ok(Math.abs(t * 30 - Math.round(t * 30)) < 0.01, `${t} is not on a frame`);
        assert.ok(Math.abs(s.out_start - out) < 1e-3);
        out += s.src_end - s.src_start;
      }
      assert.ok(Math.abs(out - r.summary.after_s) < 0.01);
    }
  });

  it("finds repeated phrases as retake hints", () => {
    const words = ["I", "think", "the", "idea", "I", "think", "the", "idea", "is", "great"].map((text, i) => ({ id: `w${i}`, text, start: i * 0.3, end: i * 0.3 + 0.25 }));
    assert.ok(retakeCandidates(words).some((c) => c.repeated.toLowerCase().startsWith("i think")));
  });
});

describe("time map", () => {
  const segs = [
    { src_start: 1, src_end: 3, out_start: 0, out_end: 2 },
    { src_start: 5, src_end: 6, out_start: 2, out_end: 3 },
  ];
  const map = new TimeMap(segs);
  it("maps both ways and knows what was cut", () => {
    assert.equal(map.toOut(2), 1);
    assert.equal(map.toOut(5.5), 2.5);
    assert.equal(map.toOut(4), null);
    assert.equal(map.toSrc(2.5), 5.5);
    assert.equal(map.toOutClamped(4), 2);
  });
  it("moves words onto the reel's clock without drift", () => {
    const words = map.mapWords([{ id: "a", text: "x", start: 1.2, end: 1.5 }, { id: "b", text: "y", start: 4, end: 4.2 }, { id: "c", text: "z", start: 5.1, end: 5.4 }]);
    assert.deepEqual(words.map((w) => [w.id, w.start, w.end]), [["a", 0.2, 0.5], ["c", 2.1, 2.4]]);
  });
});
