// AC: captions are in time with the words, and pauses between sentences can be cut. The speech
// engine runs a sentence's last word on through the pause after it; these test the correction.
// (tests/e2e/timing.mjs checks the whole chain against spoken words with known times.)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectSounds, speechThreshold } from "../../scripts/lib/cutlist.mjs";
import { tightenEnds } from "../../scripts/stages/transcribe.mjs";
import { rng } from "./helpers.mjs";

/** A 10 ms loudness track: `floor` dB everywhere, `level` dB over the given spans (seconds). */
function track(seconds, spans, { floor = -70, level = -20, jitter = 0, seed = 3 } = {}) {
  const r = rng(seed);
  const db = Array.from({ length: Math.round(seconds * 100) }, () => floor + (r() - 0.5) * 2 * jitter);
  for (const [a, b] of spans) for (let i = Math.round(a * 100); i < Math.round(b * 100); i++) db[i] = level + (r() - 0.5) * 2;
  return { hop_ms: 10, db };
}

describe("word ends", () => {
  it("pulls a sentence's last word back to where its sound stops", () => {
    // "twice." really ends at 2.4 s; the engine says 3.6 s, through the pause.
    const words = [
      { id: "w0", text: "seconds", start: 1.0, end: 1.6 },
      { id: "w1", text: "twice.", start: 1.7, end: 3.6 },
      { id: "w2", text: "next", start: 3.7, end: 4.0 },
    ];
    const energy = track(5, [[1.0, 1.6], [1.7, 2.4], [3.7, 4.0]]);
    const out = tightenEnds(words, energy);
    assert.ok(Math.abs(out[1].end - 2.46) < 0.03, `ends at ${out[1].end}`);
    assert.equal(out[1].heard_end, 3.6, "keeps what the engine said");
    assert.equal(out[0].end, 1.6, "a word that ends where its sound ends is left alone");
    assert.equal(out[1].start, 1.7, "starts never move");
  });

  it("never shortens a word below a minimum, even in silence", () => {
    const out = tightenEnds([{ id: "w0", text: "a", start: 1, end: 2 }, { id: "w1", text: "b", start: 2.1, end: 2.4 }], track(3, [[2.1, 2.4]]));
    assert.ok(out[0].end >= 1.12);
  });

  it("is not fooled by a single noisy moment in a pause", () => {
    const energy = track(5, [[1.0, 2.0]]);
    energy.db[300] = -10; // one 10 ms click at 3.0 s
    const out = tightenEnds([{ id: "w0", text: "done.", start: 1.0, end: 3.5 }, { id: "w1", text: "next", start: 1.0, end: 2.0 }], energy);
    assert.ok(out[0].end < 2.1, `ends at ${out[0].end}`);
  });

  it("finds pauses under steady room noise", () => {
    // Room noise at -40 dB with 3 dB jitter, speech at -20 dB.
    const spans = [[0.5, 1.5], [2.5, 3.5]];
    const energy = track(4, spans, { floor: -40, jitter: 3 });
    const words = [
      { id: "w0", text: "one.", start: 0.5, end: 2.4 },
      { id: "w1", text: "two", start: 2.5, end: 3.5 },
    ];
    const thr = speechThreshold(words, energy);
    assert.ok(thr > -36 && thr < -26, `threshold ${thr}`);
    const out = tightenEnds(words, energy);
    assert.ok(out[0].end < 1.65, `ends at ${out[0].end}`);
    // The noise alone is not taken for an "um" in the pause.
    assert.deepEqual(detectSounds(out, energy), []);
  });
});
