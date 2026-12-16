// AC (Milestone 3): all 4 preset looks, each a whole edit recipe, valid and original, with what
// the composer needs to draw them: surfaces, highlighter swipes, title entrances, beat zooms.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { groupWords, timeGroups } from "../../scripts/lib/captions.mjs";
import { contrastRatio, hexLum } from "../../scripts/lib/contrast.mjs";
import { listLooks, loadLook, lookFonts, validateLook } from "../../scripts/lib/look.mjs";
import { MUSIC, SFX } from "../../scripts/lib/sound.mjs";
import { beatZooms, cameraPieces, emphasisMotion, titleMotion } from "../../scripts/stages/compose.mjs";
import { fakeWords } from "./helpers.mjs";

const PRESETS = ["linen", "sticker", "mono", "marquee"];
// Names the reference product uses for its presets: ours must never match them.
const REFERENCE_NAMES = ["soft", "scrapbook", "signature", "headline"];

/** Parse #RRGGBB or rgba(r, g, b, a) into a luminance, composited over `under` for alpha. */
function lum(colour, under = 0) {
  if (colour.startsWith("#")) return hexLum(colour);
  const [r, g, b, a = 1] = colour.match(/[\d.]+/g).map(Number);
  const hex = `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  return hexLum(hex) * a + under * (1 - a);
}

describe("the four preset looks", () => {
  it("ships all four, valid, in a set order", () => {
    const ids = listLooks().looks.filter((l) => l.builtin).map((l) => l.id);
    assert.deepEqual(ids, PRESETS);
    for (const id of PRESETS) {
      const { look, dir } = loadLook(id);
      assert.deepEqual(validateLook(look, dir), [], id);
      assert.equal(look.meta.id, id);
      assert.ok(look.meta.name && look.meta.mood && look.meta.description && look.meta.best_for.length >= 3, `${id} meta`);
    }
  });

  it("uses original names, not the reference product's", () => {
    for (const id of PRESETS) {
      const { look } = loadLook(id);
      assert.ok(!REFERENCE_NAMES.includes(look.meta.name.toLowerCase()), look.meta.name);
      assert.ok(!REFERENCE_NAMES.includes(id), id);
    }
  });

  it("differ from each other in type, colour, captions, pace and sound", () => {
    const looks = PRESETS.map((id) => loadLook(id).look);
    const distinct = (f) => new Set(looks.map(f)).size;
    assert.equal(distinct((l) => `${l.type.body.family} ${l.type.body.weight}`), 4, "caption type");
    assert.equal(distinct((l) => l.palette.highlight), 4, "highlight colour");
    assert.equal(distinct((l) => l.captions.entrance), 4, "caption entrance");
    assert.equal(distinct((l) => l.sound.music), 4, "music bed");
    assert.ok(distinct((l) => l.pacing.default_cut_mode) >= 2, "pace");
    assert.ok(distinct((l) => l.motion.title_entrance) >= 4, "title entrance");
  });

  it("only use bundled fonts, sounds and music beds", () => {
    for (const id of PRESETS) {
      const { look, dir } = loadLook(id);
      assert.deepEqual(lookFonts(look, dir).missing, [], id);
      for (const s of Object.values(look.sound.sfx)) if (s) assert.ok(SFX[s], `${id}: ${s}`);
      assert.ok(MUSIC[look.sound.music], `${id}: ${look.sound.music}`);
    }
  });

  it("keep text on a surface readable: at least 4.5:1 against its own pill or bar", () => {
    for (const id of PRESETS) {
      const { look } = loadLook(id);
      if (!look.captions.surface) continue;
      const bar = look.palette.caption_bar;
      // Over the darkest and the brightest picture, for a translucent bar.
      for (const under of [0, 1]) {
        const ratio = contrastRatio(lum(id === "sticker" ? look.palette.ink : look.palette.text), lum(bar, under));
        assert.ok(ratio >= 4.5, `${id} captions ${ratio.toFixed(2)}:1 over ${under ? "white" : "black"}`);
        const em = contrastRatio(lum(look.palette.highlight), lum(bar, under));
        assert.ok(em >= 3, `${id} highlighted word ${em.toFixed(2)}:1`);
      }
    }
  });

  it("keep their CSS to the look's own classes, with no outside requests", () => {
    for (const id of PRESETS) {
      const css = readFileSync(join(loadLook(id).dir, "look.css"), "utf8");
      assert.doesNotMatch(css, /@import|url\(\s*["']?https?:/i, id);
      for (const cls of ["rs-cap-line", "rs-hook-card", "rs-hook-text", "rs-section-text", "rs-end-pill"]) assert.match(css, new RegExp(`\\.${cls}\\b`), `${id} styles .${cls}`);
    }
  });

  it("respect the PRD's caption rules: at most 2 lines, a word limit, a loud look with 1-2 words", () => {
    for (const id of PRESETS) {
      const { look } = loadLook(id);
      assert.ok(look.captions.max_lines <= 2);
      assert.ok(look.captions.words_per_group.max <= 5);
    }
    const loud = loadLook("marquee").look;
    assert.deepEqual(loud.captions.words_per_group, { min: 1, max: 2 });
    assert.equal(loud.type.case, "upper");
    const words = fakeWords(300).map((w) => ({ ...w, display: w.text.toUpperCase() }));
    for (const g of groupWords(words, { ...loud.captions.words_per_group, maxChars: loud.captions.max_chars })) assert.ok(g.length <= 2);
  });
});

describe("composer features the looks use", () => {
  const groups = timeGroups(groupWords(fakeWords(200).map((w) => ({ ...w, display: w.text })), { min: 1, max: 2, maxChars: 14 }), { duration: 120 });

  it("adds beat zooms on highlighted words, spaced apart and clear of the plan's own", () => {
    const em = new Set(groups.filter((_, i) => i % 3 === 0).map((g) => g.words[0].id));
    const beats = beatZooms(groups, em, [10], 2.8, { start: 2.2, duration: 120 });
    assert.ok(beats.length > 10);
    const all = [10, ...beats.map((b) => b.t)].sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) assert.ok(all[i] - all[i - 1] >= 2.8 - 1e-9, `${all[i - 1]} -> ${all[i]}`);
    assert.ok(beats.every((b) => b.t >= 2.2 && b.t < 119));
    assert.deepEqual(beatZooms(groups, em, [], null), []);
  });

  it("makes hard punch-ins for a sharp look and soft ones for a calm one", () => {
    const edl = { segments: [{ out_start: 0, out_end: 10 }] };
    const sharp = cameraPieces(edl, loadLook("mono").look, [{ t: 3, hold: 0.5 }]);
    const calm = cameraPieces(edl, loadLook("linen").look, [{ t: 3, hold: 0.5 }]);
    const rise = (pieces) => pieces.find((p) => p.s1 > p.s0 * 1.02);
    assert.ok(rise(sharp).t1 - rise(sharp).t0 < 0.1 && rise(sharp).ease === "expo.out");
    assert.ok(rise(calm).t1 - rise(calm).t0 > 0.3);
  });

  it("swipes a highlighter in behind the word, or pops it, inside the caption's time", () => {
    const g = { start: 1, end: 1.6, words: [{ el: "c-w0", start: 1.05, em: true }, { el: "c-w1", start: 1.3, em: false }] };
    const swipe = emphasisMotion(g, "swipe");
    assert.equal(swipe.length, 1);
    assert.match(swipe[0], /#c-w0-sw.*scaleX: 0.*scaleX: 1/);
    const pop = emphasisMotion(g, "pop");
    assert.equal(pop.length, 2);
    assert.deepEqual(emphasisMotion(g, null), []);
  });

  it("brings titles in the look's way: rise, pop, slam or a typed wipe", () => {
    const mo = loadLook("linen").look.motion;
    assert.match(titleMotion("t", "rise", 1, 3, mo)[0], /y: 22/);
    assert.match(titleMotion("t", "pop", 1, 3, mo)[0], /back\.out/);
    assert.match(titleMotion("t", "slam", 1, 3, mo)[0], /scale: 1\.45/);
    assert.match(titleMotion("t", "wipe", 1, 3, mo)[0], /clipPath: "inset\(0% 100%.*steps\(/);
    // A short title keeps its fades inside its time.
    for (const kind of ["rise", "pop", "slam", "wipe"]) assert.ok(titleMotion("t", kind, 1, 2, mo).every((l) => l.includes(", 1);") || /, 1\.\d+\);$/.test(l)));
  });
});
