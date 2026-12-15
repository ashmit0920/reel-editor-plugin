// AC: the person picks a look by seeing it on their own clip. These test which frame and which
// words the previews use; tests/e2e/flow.mjs makes the pictures.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { previewMoment, previewWords } from "../../scripts/stages/look-previews.mjs";

describe("look previews", () => {
  it("uses a moment with a typical-sized face, away from the start and end", () => {
    const boxes = [
      { t: 1, w: 300 }, // opening, skipped
      { t: 20, w: 320 },
      { t: 30, w: 900 }, // a close-up: not typical
      { t: 40, w: 340 },
      { t: 50, w: 330 }, // past 80%: skipped
      { t: 59, w: 310 }, // ending, skipped
    ].map((b) => ({ ...b, x: 300, y: 300, h: b.w }));
    const m = previewMoment({ boxes }, 60);
    assert.equal(m.t, 40);
    assert.equal(previewMoment({ boxes: [] }, 60).t, 30, "no face: the middle");
  });

  it("shows their own words: the planned opening line, else their first sentence", () => {
    const words = "So here is the thing. Nobody tells you how much light matters for video at all.".split(" ").map((text, i) => ({ id: `w${i}`, text }));
    const draft = previewWords(words, null);
    assert.equal(draft.hook, "So here is the thing.");
    assert.equal(draft.caption.length, 3);
    assert.equal(draft.caption.filter((w) => w.em).length, 1, "one highlighted word");
    assert.equal(previewWords(words, { hook: { text: "light beats gear" } }).hook, "light beats gear");
    const long = "one two three four five six seven eight nine ten".split(" ").map((text, i) => ({ id: `w${i}`, text }));
    assert.equal(previewWords(long, null, 8).hook.split(" ").length, 8, "kept within the look's limit");
  });
});
