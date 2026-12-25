// AC (M5, F14): 60 effects at launch grouped by use, each a snippet with a manifest entry, a
// looping preview and a tag to copy; the reel can use one by its id.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { boardPage, effectStamp, manifest } from "../../scripts/build-effects.mjs";
import { contrast } from "../../scripts/lib/colour.mjs";
import { checkEffect, effectBlock, effectFile, effectSize, effectsDir, effectTag, effectVars, EFFECT_GROUPS, EFFECT_ROLES, fillEffect, FULL_FRAME, hookEndOf, listEffects, loadEffect } from "../../scripts/lib/effects.mjs";
import { listLooks, loadLook } from "../../scripts/lib/look.mjs";
import { pluginPath, readJson } from "../../scripts/lib/util.mjs";

const all = listEffects();
const looks = listLooks().looks.filter((l) => l.builtin).map((l) => loadLook(l.id).look);

describe("effects board", () => {
  it("has 60 effects over the five groups", () => {
    assert.ok(all.length >= 60, String(all.length));
    for (const g of EFFECT_GROUPS) assert.ok(all.filter((e) => e.group === g.id).length >= 10, g.id);
    assert.equal(new Set(all.map((e) => e.name)).size, all.length, "names are unique");
  });

  it("has a manifest, board and previews that match the effects", () => {
    const m = readJson(join(effectsDir(), "manifest.json"));
    assert.deepEqual(m, manifest(all), "run node scripts/build-effects.mjs");
    assert.equal(readFileSync(join(effectsDir(), "board.html"), "utf8"), boardPage(m), "run node scripts/build-effects.mjs");
    for (const e of m.effects) {
      assert.equal(e.tag, `use effect: ${e.id}`);
      for (const f of [e.preview, e.still]) {
        const size = statSync(join(effectsDir(), f)).size;
        assert.ok(size > 1000 && size < 200_000, `${f}: ${size} bytes`);
      }
    }
  });

  it("works from a double click: nothing on the board comes from the internet", () => {
    assert.doesNotMatch(readFileSync(join(effectsDir(), "board.html"), "utf8"), /(src|href)="https?:/);
  });

  it("remakes a preview when its effect changes", () => {
    const e = loadEffect("lower-third");
    assert.equal(effectStamp(e), effectStamp({ ...e }));
    assert.notEqual(effectStamp(e), effectStamp(loadEffect("big-number")));
  });

  for (const e of all) {
    it(`${e.id} is complete and self-contained`, () => {
      assert.match(e.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
      assert.ok(EFFECT_ROLES.includes(e.role));
      assert.ok(e.name && /^[A-Z].*\.$/.test(e.about));
      const src = readFileSync(join(e.dir, "effect.html"), "utf8");
      // Every frame must come out the same whenever it's drawn, and nothing may be fetched.
      assert.doesNotMatch(src, /Math\.random|Date\.now|new Date|setTimeout|setInterval|requestAnimationFrame|fetch\(|https?:|url\(|<img|<video|@import/);
      assert.doesNotMatch(src, /repeat:\s*-1/);
      if (e.text) {
        assert.deepEqual(checkEffect({ id: e.id, text: e.text.example }, e), [], "its own example fits");
        assert.ok(e.size, "says how much room it needs");
        assert.match(e.markup, /\{\{/, "shows its words");
      }
      if (FULL_FRAME.has(e.role)) assert.ok(!e.text, "covers the frame, so it has no words");
      if (e.role === "transition") assert.ok(e.seconds <= 1);
    });
  }
});

describe("effects in a reel", () => {
  const look = looks[0];
  const file = (id, text, more = {}) => effectFile(loadEffect(id), { compId: "fx-0", text, look, vars: "", seconds: 2, box: { left: 140, width: 800, y: 900, h: 200 }, ...more });

  it("fills in words, parts, numbers and codes, and nothing can break out of the text", () => {
    assert.match(fillEffect(loadEffect("before-after-split"), "one | two", look), />one<[\s\S]*>two</);
    assert.equal((fillEffect(loadEffect("big-number"), "1,240 | x", look).match(/class="od-s"/g) || []).length, 4);
    assert.match(fillEffect(loadEffect("code-ticket"), "10% off | HELLO10", look), /HELLO10/, "a code keeps its capitals");
    const html = file("typewriter-line", '<img src=x onerror="a">');
    assert.doesNotMatch(html, /<img/);
    assert.doesNotMatch(file("lower-third", "</script><b> | x"), /<\/script><b>/i);
  });

  it("keeps two uses of one effect apart", () => {
    const a = file("lower-third", "a | b");
    assert.match(a, /data-composition-id="fx-0"/);
    assert.match(a, /const q = .*#fx-0-box/);
  });

  it("gives every surface a colour that reads on it, in every look", () => {
    for (const l of looks) {
      const v = Object.fromEntries([...effectVars(l).matchAll(/--fx-([a-z-]+):([^;]+)/g)].map((m) => [m[1], m[2]]));
      assert.ok(contrast(v["on-card"], v.card) >= 4.5, `${l.meta.id} card`);
      assert.ok(contrast(v["on-accent"], v.accent) >= 3, `${l.meta.id} accent ${v["on-accent"]} on ${v.accent}`);
    }
  });

  it("never asks for more width than the clear area", () => {
    for (const l of looks) for (const e of all.filter((x) => x.text)) assert.ok(effectSize(e, e.text.example, l, 800)(1).width <= 800, e.id);
  });

  it("counts words that outgrow their spot", () => {
    assert.deepEqual(effectBlock({ x: 300, y: 500, w: 100, h: 50 }, { x: 200, y: 450, w: 400, h: 200 }), { x: 200, y: 450, w: 400, h: 200 });
    assert.equal(effectBlock({ x: 100, y: 500, w: 700, h: 50 }, { x: 200, y: 450, w: 400, h: 200 }).w, 716);
  });

  it("refuses what doesn't fit, in words Claude can act on", () => {
    const e = loadEffect("before-after-split");
    assert.match(checkEffect({ id: "x" }, null)[0], /no effect called/);
    assert.match(checkEffect({ id: e.id }, e)[0], /text is needed/);
    assert.match(checkEffect({ id: e.id, text: "just one" }, e)[0], /2 parts/);
    assert.match(checkEffect({ id: "big-number", text: "lots | of people" }, loadEffect("big-number"))[0], /number/);
    assert.match(checkEffect({ id: "flash-cut", text: "hi" }, loadEffect("flash-cut"))[0], /no words/);
    assert.match(checkEffect({ id: e.id, text: "a | b", seconds: 90 }, e)[0], /seconds/);
    assert.equal(loadEffect("../looks/linen"), null);
  });

  it("holds the opening until its effect has gone", () => {
    const plan = { hook: { show: true, text: "x" }, effects: [{ id: "hook-word-stack", seconds: 4 }] };
    assert.ok(Math.abs(hookEndOf(plan, look) - 4.15) < 0.01);
    assert.ok(hookEndOf({ hook: { show: true } }, look) < 3);
  });

  it("documents the tag people paste", () => {
    assert.equal(effectTag("hook-underline-swipe"), "use effect: hook-underline-swipe");
    assert.ok(readFileSync(pluginPath("skills", "reel-studio", "references", "effects.md"), "utf8").includes("use effect:"));
    assert.ok(existsSync(join(effectsDir(), "hook-underline-swipe")));
  });
});
