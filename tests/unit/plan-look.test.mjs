// The plan's rules, looks and quick changes, and the render settings.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { applyTweak, highlightReads, listLooks, loadLook, shiftColour, TWEAKS, validateLook } from "../../scripts/lib/look.mjs";
import { contrast, luminance, parseColour, toHsl } from "../../scripts/lib/colour.mjs";
import { checkPlan, tweakLook, wordsView } from "../../scripts/stages/plan.mjs";
import { renderWorkers } from "../../scripts/stages/render.mjs";
import { readJson } from "../../scripts/lib/util.mjs";
import { tempDir } from "./helpers.mjs";

const words = ["Wikipedia", "should", "not", "work.", "But", "it", "works.", "um", "Open", "content", "matters."].map((text, i) => ({ id: `w${i}`, text, start: 0.5 + i * 0.6, end: 0.5 + i * 0.6 + 0.45 }));
const kept = words.filter((w) => w.id !== "w7");

function fixture(dir) {
  mkdirSync(join(dir, "logs"), { recursive: true });
  writeFileSync(join(dir, "project.json"), JSON.stringify({ schema: 1, slug: "t", probe: { duration: 8 }, cut_mode: "natural", stages: { render: { done: true }, qa: { done: true }, compose: { done: true } } }));
  writeFileSync(join(dir, "look.json"), JSON.stringify(loadLook("linen").look));
  writeFileSync(join(dir, "transcript.json"), JSON.stringify({ duration: 8, words }));
  writeFileSync(join(dir, "edl.json"), JSON.stringify({ mode: "natural", duration: 7.4, segments: [], words: kept }));
}

describe("plan check", () => {
  let tmp;
  before(() => {
    tmp = tempDir();
    fixture(tmp.dir);
  });
  after(() => tmp.cleanup());
  const write = (plan) => writeFileSync(join(tmp.dir, "plan.json"), JSON.stringify({ version: 1, look: "linen", music: true, sfx: [], zooms: [], highlights: [], titles: [], caption_fixes: {}, hook: { text: "Wikipedia shouldn't work.", show: true }, end_card: { text: "save this", show: true }, ...plan }));

  it("accepts a good plan, writes the plan card and marks later steps out of date", () => {
    write({ highlights: ["w0", "w9"], zooms: [{ at: "w6", kind: "punch" }], caption_fixes: { w7: "" } });
    const res = checkPlan(tmp.dir);
    assert.deepEqual(res.problems, []);
    assert.ok(existsSync(join(tmp.dir, "plan.md")));
    const stages = readJson(join(tmp.dir, "project.json")).stages;
    assert.equal(stages.plan.done, true);
    assert.equal(stages.render.done, false);
    assert.equal(stages.qa.done, false);
  });

  it("refuses a long hook, cut words, unknown sounds and long caption fixes", () => {
    write({ hook: { text: "one two three four five six seven eight nine", show: true }, highlights: ["w7"], sfx: [{ at: "w1", sound: "airhorn" }], caption_fixes: { w2: "far too many words here" } });
    const { problems } = checkPlan(tmp.dir);
    assert.ok(problems.some((p) => p.startsWith("hook.text has more than")));
    assert.ok(problems.some((p) => p.includes("highlight w7")));
    assert.ok(problems.some((p) => p.includes("airhorn")));
    assert.ok(problems.some((p) => p.startsWith("caption_fixes: w2")));
  });

  it("refuses a title during the opening line", () => {
    write({ titles: [{ at: "w1", text: "too early" }] });
    assert.ok(checkPlan(tmp.dir).problems.some((p) => p.includes("while the hook")));
  });

  it("shows Claude the words with ids, marking what the cut removed", () => {
    const v = wordsView(tmp.dir);
    assert.match(v.text, /w0:Wikipedia/);
    assert.match(v.text, /\{w7:um\}/);
    assert.equal(v.kept, kept.length);
  });
});

describe("looks", () => {
  it("ships Linen, and it is valid", () => {
    assert.ok(listLooks().looks.some((l) => l.id === "linen"));
    assert.deepEqual(validateLook(loadLook("linen").look), []);
  });

  it("applies every quick change to every look within bounds, twice over", () => {
    for (const id of ["linen", "sticker", "mono", "marquee"]) {
      for (const name of Object.keys(TWEAKS)) {
        const look = structuredClone(loadLook(id).look);
        applyTweak(applyTweak(look, name), name);
        assert.deepEqual(validateLook(look), [], `${id} ${name}`);
        assert.ok(look.type.caption_size >= 40 && look.type.caption_size <= 132, `${id} ${name}`);
        assert.ok(look.motion.punch_scale <= 1.15 && look.motion.punch_scale >= 1, `${id} ${name}`);
      }
      const before = loadLook(id).look;
      const big = applyTweak(structuredClone(before), "bigger-captions");
      assert.ok(big.type.caption_size > before.type.caption_size, `${id} bigger`);
      const small = applyTweak(structuredClone(before), "smaller-captions");
      assert.ok(small.type.caption_size < before.type.caption_size, `${id} smaller`);
    }
  });

  it("warms and cools colours without breaking what reads", () => {
    for (const id of ["linen", "sticker", "mono", "marquee"]) {
      const before = loadLook(id).look;
      const warm = applyTweak(structuredClone(before), "warmer-colours");
      const cool = applyTweak(structuredClone(before), "cooler-colours");
      assert.notDeepEqual(warm.palette, before.palette, `${id} warmer changes something`);
      assert.notDeepEqual(cool.palette, before.palette, `${id} cooler changes something`);
      // The highlight is what the eye sees first: the change must show there, not only in a tint.
      const step = (a, b) => {
        const [x, y] = [parseColour(a), parseColour(b)];
        return Math.max(Math.abs(x.r - y.r), Math.abs(x.g - y.g), Math.abs(x.b - y.b));
      };
      assert.ok(step(warm.palette.highlight, before.palette.highlight) >= 12, `${id} warmer highlight shows (${before.palette.highlight} -> ${warm.palette.highlight})`);
      assert.ok(step(cool.palette.highlight, before.palette.highlight) >= 12, `${id} cooler highlight shows (${before.palette.highlight} -> ${cool.palette.highlight})`);
      for (const l of [warm, cool]) {
        assert.ok(highlightReads(l, l.palette.highlight), `${id} highlight still reads`);
        if (l.captions.surface) {
          const text = luminance(l.palette.caption_bar, 1) > 0.5 ? l.palette.ink : l.palette.text;
          assert.ok(contrast(text, l.palette.caption_bar) >= 4.5, `${id} caption text on its bar`);
        }
      }
    }
    // Coral gets cooler as raspberry, not magenta; lime warms toward yellow.
    assert.ok(Math.abs(toHsl(parseColour(shiftColour("#E8502F", -1))).h - 350) < 12);
    assert.ok(toHsl(parseColour(shiftColour("#C8FF4D", 1))).h < toHsl(parseColour("#C8FF4D")).h);
    // Near-white text takes a tint, it does not change colour.
    assert.ok(luminance(shiftColour("#FFFFFF", 1)) > 0.85);
  });

  it("cycles the highlight through colours that read in the look", () => {
    for (const id of ["linen", "sticker", "mono", "marquee"]) {
      const l = structuredClone(loadLook(id).look);
      const seen = new Set([l.palette.highlight]);
      for (let i = 0; i < 3; i++) {
        applyTweak(l, "new-highlight");
        assert.ok(highlightReads(l, l.palette.highlight), `${id} ${l.palette.highlight}`);
        seen.add(l.palette.highlight);
      }
      assert.ok(seen.size >= 3, `${id} offers a choice`);
    }
  });

  it("makes the pace calmer or livelier through the zoom beats too", () => {
    const loud = loadLook("marquee").look;
    assert.ok(applyTweak(structuredClone(loud), "calmer").pacing.beat_zoom_every_s > loud.pacing.beat_zoom_every_s);
    assert.ok(applyTweak(structuredClone(loud), "livelier").pacing.beat_zoom_every_s < loud.pacing.beat_zoom_every_s);
    assert.equal(applyTweak(structuredClone(loadLook("linen").look), "livelier").pacing.beat_zoom_every_s, 8);
  });

  it("changes only the reel's own copy, never the preset", () => {
    const tmp = tempDir();
    try {
      fixture(tmp.dir);
      const preset = readFileSync(join(loadLook("linen").dir, "look.json"), "utf8");
      tweakLook(tmp.dir, "bigger-captions");
      assert.equal(readFileSync(join(loadLook("linen").dir, "look.json"), "utf8"), preset);
      assert.ok(readJson(join(tmp.dir, "look.json")).type.caption_size > JSON.parse(preset).type.caption_size);
      assert.equal(readJson(join(tmp.dir, "project.json")).stages.qa.done, false);
    } finally {
      tmp.cleanup();
    }
  });
});

describe("render settings", () => {
  it("uses one worker per core, leaving one free, at most 4", () => {
    assert.equal(renderWorkers("cores", 4, 1), 1);
    assert.equal(renderWorkers("cores", 4, 4), 3);
    assert.equal(renderWorkers("cores", 4, 10), 4);
    assert.equal(renderWorkers(2, 4, 10), 2);
    assert.equal(renderWorkers("auto", 4, 10), "auto");
  });
});
