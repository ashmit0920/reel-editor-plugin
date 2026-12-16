// AC (Milestone 3): the person can save their own look, from quick changes to a preset or from
// the look builder, and it works like any preset; a built look never carries anyone's branding.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { contrast, luminance } from "../../scripts/lib/colour.mjs";
import { highlightReads, listLooks, loadLook, validateLook } from "../../scripts/lib/look.mjs";
import { buildLook, checkSpec, makeLook, pictureColours, shotChanges, study, studyInputs, TYPE_CHOICES } from "../../scripts/stages/builder.mjs";
import { lookId, saveLook } from "../../scripts/stages/looks.mjs";
import { chooseLook, tweakLook } from "../../scripts/stages/plan.mjs";
import { run } from "../../scripts/lib/util.mjs";
import { tempDir } from "./helpers.mjs";

let tmp;
let prevHome;
before(() => {
  tmp = tempDir();
  prevHome = process.env.REEL_STUDIO_HOME;
  process.env.REEL_STUDIO_HOME = tmp.dir;
});
after(() => {
  if (prevHome === undefined) delete process.env.REEL_STUDIO_HOME;
  else process.env.REEL_STUDIO_HOME = prevHome;
  tmp.cleanup();
});

function project(name) {
  const dir = join(tmp.dir, "Projects", name);
  mkdirSync(join(dir, "logs"), { recursive: true });
  writeFileSync(join(dir, "project.json"), JSON.stringify({ schema: 1, slug: name, stages: {} }));
  return dir;
}

const SPEC = {
  name: "Field Notes",
  mood: "Bold and direct",
  best_for: ["science", "explainers", "education"],
  description: "Huge outlined capitals and a pale blue highlighter.",
  captions: { style: "outline", words: [1, 2], position: "middle", entrance: "punch-words", emphasis: "swipe" },
  type: { captions: "condensed", titles: "condensed", label: "sans-heavy", case: "upper", size: "huge" },
  colours: { text: "#FFFFFF", highlight: "#7CC4FF" },
  pace: "medium",
  sound: { effects: "crisp", music: "pulse-minimal" },
  end_text: "more next week",
};

describe("save as my look", () => {
  it("saves a reel's look with its quick changes, described in plain words, and lists it", () => {
    const p = project("a");
    chooseLook(p, "sticker");
    tweakLook(p, "warmer-colours");
    tweakLook(p, "bigger-captions");
    tweakLook(p, "bigger-captions");
    const res = saveLook(p, "Ana's Sunny Look");
    assert.equal(res.look, "anas-sunny-look");
    assert.equal(res.description, "Based on Sticker, with warmer colours and bigger captions.");
    const listed = listLooks().looks.find((l) => l.id === res.look);
    assert.ok(listed && !listed.builtin && listed.based_on === "sticker");
    const { look, css, dir } = loadLook(res.look);
    assert.deepEqual(validateLook(look, dir), []);
    assert.ok(look.type.caption_size > loadLook("sticker").look.type.caption_size);
    assert.match(css, /\.rs-hook-card/);
    // Own looks come after the presets, and never take a preset's name.
    assert.deepEqual(listLooks().looks.slice(0, 4).map((l) => l.id), ["linen", "sticker", "mono", "marquee"]);
    const again = saveLook(p, "Ana's Sunny Look");
    assert.equal(again.look, "anas-sunny-look-2");
    assert.equal(saveLook(p, "Linen").look, "linen-2");
  });

  it("starts quick changes afresh when a new look is chosen", () => {
    const p = project("b");
    chooseLook(p, "linen");
    tweakLook(p, "calmer");
    chooseLook(p, "mono");
    assert.match(saveLook(p, "Plain Mono").description, /^Based on Mono\.$/);
  });

  it("makes folder-safe ids from any name", () => {
    assert.equal(lookId("Café Crème!"), "cafe-creme");
    assert.equal(lookId("   "), "my-look");
    assert.equal(lookId("../../etc"), "etc");
  });
});

describe("look builder: make", () => {
  it("builds a valid look from a spec, with our fonts and the chosen style", () => {
    const { look, css, base } = buildLook(SPEC);
    assert.equal(base, "marquee");
    assert.deepEqual(validateLook(look), []);
    assert.equal(look.type.body.family, "Anton");
    assert.equal(look.type.case, "upper");
    assert.deepEqual(look.captions.words_per_group, { min: 1, max: 2 });
    assert.equal(look.captions.emphasis_motion, "swipe");
    assert.equal(look.palette.highlight, "#7CC4FF");
    assert.equal(look.titles.end.default_text, "more next week");
    assert.match(css, /Look builder/);
    assert.doesNotMatch(css, /url\(\s*["']?https?:|@import/);
  });

  it("keeps every built look readable, whatever colours were asked for", () => {
    for (const style of ["plain", "pill", "bar", "outline"]) {
      for (const colours of [{ surface: "#777777", text: "#888888", highlight: "#7A7A7A" }, { surface: "#FFFFFF", text: "#FFFFFF", highlight: "#FFFF00" }, { text: "#202020", highlight: "#101010" }]) {
        const { look } = buildLook({ name: "T", captions: { style }, colours });
        assert.ok(highlightReads(look, look.palette.highlight), `${style} highlight ${look.palette.highlight}`);
        if (style === "pill" || style === "bar") {
          const bar = look.palette.caption_bar;
          const text = luminance(bar, 1) > 0.5 ? look.palette.ink : look.palette.text;
          assert.ok(Math.min(contrast(text, bar, 0), contrast(text, bar, 1)) >= 4.5, `${style} ${JSON.stringify(colours)}`);
        } else assert.ok(luminance(look.palette.text) >= 0.5, `${style} bare text stays light`);
      }
    }
  });

  it("offers every type choice from the bundled catalogue", () => {
    for (const [k, t] of Object.entries(TYPE_CHOICES)) {
      const { look } = buildLook({ name: "T", type: { captions: k, titles: k } });
      assert.deepEqual(validateLook(look), [], k);
      assert.equal(look.type.body.family, t.family);
    }
  });

  it("refuses handles, links and marks, and says what to fix", () => {
    assert.ok(checkSpec({ ...SPEC, name: "@somecreator" }).some((p) => p.includes("branding")));
    assert.ok(checkSpec({ ...SPEC, end_text: "visit www.example.com" }).some((p) => p.includes("branding")));
    assert.ok(checkSpec({ ...SPEC, description: "Their style™" }).some((p) => p.includes("branding")));
    assert.ok(checkSpec({ ...SPEC, captions: { style: "neon" } }).some((p) => p.includes("captions.style")));
    assert.ok(checkSpec({ ...SPEC, captions: { words: [3, 9] } }).some((p) => p.includes("captions.words")));
    assert.ok(checkSpec({ ...SPEC, sound: { music: "their-song" } }).some((p) => p.includes("sound.music")));
    assert.deepEqual(checkSpec(SPEC), []);
    assert.throws(() => buildLook({ name: "" }), /couldn't build/);
  });

  it("saves a built look into the person's Looks folder", () => {
    const res = makeLook(SPEC);
    assert.equal(res.look, "field-notes");
    assert.ok(existsSync(join(tmp.dir, "Looks", "field-notes", "look.json")));
    assert.ok(listLooks().looks.some((l) => l.id === "field-notes" && !l.builtin));
    const { look, dir } = loadLook("field-notes");
    assert.deepEqual(validateLook(look, dir), []);
    assert.equal(look.meta.based_on, "marquee");
  });

  it("updates the person's own look in place, and never a built-in one", () => {
    const res = makeLook({ ...SPEC, pace: "fast", replace: "field-notes" });
    assert.equal(res.look, "field-notes");
    assert.equal(loadLook("field-notes").look.pacing.default_cut_mode, "tight");
    assert.equal(listLooks().looks.filter((l) => l.id.startsWith("field-notes")).length, 1);
    assert.throws(() => makeLook({ ...SPEC, replace: "linen" }), /only change looks you made/);
    assert.equal(loadLook("linen").look.meta.name, "Linen");
  });
});

describe("look builder: study", () => {
  it("measures shot changes, colours and pace from a reel, without touching it", async () => {
    const portfolio = join(tmp.dir, "Portfolio");
    mkdirSync(portfolio, { recursive: true });
    const reel = join(portfolio, "mine.mp4");
    // 6 s vertical: red 0-2 s, blue 2-4 s, green 4-6 s, with a tone: two hard cuts.
    await run("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=360x640:d=2:r=30", "-f", "lavfi", "-i", "color=c=blue:s=360x640:d=2:r=30", "-f", "lavfi", "-i", "color=c=green:s=360x640:d=2:r=30", "-f", "lavfi", "-i", "sine=f=300:d=6", "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", reel]);
    const before = readFileSync(reel);
    const cuts = await shotChanges(reel);
    assert.equal(cuts.length, 2);
    assert.ok(Math.abs(cuts[0] - 2) < 0.1 && Math.abs(cuts[1] - 4) < 0.1);
    const colours = await pictureColours(reel, 6);
    assert.ok(colours.length >= 3, colours.join());
    assert.deepEqual(studyInputs(), [reel]);
    const res = await study();
    assert.equal(res.reels.length, 1);
    assert.equal(res.reels[0].shots, 3);
    assert.equal(res.reels[0].vertical, true);
    assert.ok(existsSync(res.reels[0].sheet));
    assert.equal(res.summary.pace, "fast");
    assert.ok(readFileSync(reel).equals(before), "the reel is never changed");
  });

  it("says plainly when there is nothing to study", () => {
    assert.throws(() => studyInputs([join(tmp.dir, "nope.mp4")]), /couldn't find/);
  });
});
