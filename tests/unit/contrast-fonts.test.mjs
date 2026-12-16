// AC: captions can be read on any picture, and a reel needs nothing from the internet to look
// right. These test the contrast measure and its fix, the bundled fonts and the local GSAP.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { contrastRatio, hexLum, loadFrames, regionLum } from "../../scripts/lib/contrast.mjs";
import { fontCatalog, listLooks, loadLook, lookFonts, validateLook } from "../../scripts/lib/look.mjs";
import { safeRect } from "../../scripts/lib/layout.mjs";
import { TimeMap } from "../../scripts/lib/timemap.mjs";
import { loadConfig, pluginPath, run } from "../../scripts/lib/util.mjs";
import { engineDir } from "../../scripts/lib/hf.mjs";
import { copyFonts, fontFaces, localGsap } from "../../scripts/stages/compose.mjs";
import { nextFix, worstContrast } from "../../scripts/stages/qa.mjs";
import { tempDir } from "./helpers.mjs";

/** A clip of `frames` grey frames, each a flat grey `level`, at 10x18 pixels. */
const flat = (levels, fps = 5) => {
  const w = 10;
  const h = 18;
  return { fps, w, h, frames: levels.map((v) => new Uint8Array(w * h).fill(v)) };
};

describe("contrast measure", () => {
  it("matches WCAG for black and white", () => {
    assert.equal(hexLum("#000000"), 0);
    assert.ok(Math.abs(hexLum("#FFFFFF") - 1) < 1e-9);
    assert.ok(Math.abs(contrastRatio(1, 0) - 21) < 1e-9);
    assert.ok(Math.abs(contrastRatio(hexLum("#777777"), 1) - 4.48) < 0.01);
  });

  it("reads the picture behind a box, counting a bright patch", () => {
    const clip = flat([16, 235]);
    assert.equal(regionLum(clip, 0, { x: 0, y: 0, w: 1080, h: 1920 }), 0);
    assert.ok(Math.abs(regionLum(clip, 0.2, { x: 0, y: 0, w: 1080, h: 1920 }) - 1) < 1e-9);
    // Dark frame with a white strip covering 30% of the box: the 90th percentile sees it.
    const f = clip.frames[0];
    for (let y = 0; y < 18; y++) for (let x = 7; x < 10; x++) f[y * 10 + x] = 235;
    assert.ok(regionLum(clip, 0, { x: 0, y: 0, w: 1080, h: 1920 }) > 0.9);
    assert.equal(regionLum(clip, 0, { x: 0, y: 0, w: 540, h: 1920 }), 0);
  });

  it("follows the reel's clock back to the clip, and the camera zoom", () => {
    // Clip: dark for 2 s, bright after. The reel keeps 0-1 s and 3-4 s of it.
    const clip = flat([...Array(10).fill(16), ...Array(10).fill(235)]);
    const map = new TimeMap([
      { src_start: 0, src_end: 1, out_start: 0, out_end: 1 },
      { src_start: 3, src_end: 4, out_start: 1, out_end: 2 },
    ]);
    const reel = { width: 1080, height: 1920, origin: { x: 540, y: 960 }, camera: [{ t0: 0, t1: 2, s0: 1, s1: 1, ease: "none" }] };
    const box = { x: 300, y: 1300, w: 480, h: 90 };
    const early = worstContrast({ start: 0.1, end: 0.9 }, box, reel, clip, map, "#FFFBF4");
    const late = worstContrast({ start: 1.1, end: 1.9 }, box, reel, clip, map, "#FFFBF4");
    assert.ok(early.ratio > 15, `dark picture ${early.ratio}`);
    assert.ok(late.ratio < 1.1, `white picture ${late.ratio}`);
    // Bright only on the left half of the picture; a 2x zoom pulls the
    // left-hand footage under a box that sits right of centre (zoom about the left edge).
    const half = flat([16]);
    for (let y = 0; y < 18; y++) for (let x = 0; x < 5; x++) half.frames[0][y * 10 + x] = 235;
    const right = { x: 600, y: 900, w: 200, h: 100 };
    const still = { ...reel, camera: [{ t0: 0, t1: 9, s0: 1, s1: 1, ease: "none" }] };
    const zoom = { ...reel, origin: { x: 0, y: 960 }, camera: [{ t0: 0, t1: 9, s0: 2, s1: 2, ease: "none" }] };
    const m = new TimeMap([{ src_start: 0, src_end: 1, out_start: 0, out_end: 1 }]);
    assert.ok(worstContrast({ start: 0, end: 0.2 }, right, still, half, m, "#FFFBF4").ratio > 15);
    assert.ok(worstContrast({ start: 0, end: 0.2 }, right, zoom, half, m, "#FFFBF4").ratio < 1.1);
  });

  it("catches a bright shot that cuts in for a moment while a caption is on screen", () => {
    // Dark, then 0.6 s of white (1.2-1.8 s), then dark again; the caption is on screen 0-2 s.
    const clip = flat([16, 16, 16, 16, 16, 16, 235, 235, 235, 16, 16, 16]);
    const reel = { width: 1080, height: 1920, origin: { x: 540, y: 960 }, camera: [] };
    const m = new TimeMap([{ src_start: 0, src_end: 2.4, out_start: 0, out_end: 2.4 }]);
    const r = worstContrast({ start: 0, end: 2 }, { x: 300, y: 1300, w: 480, h: 90 }, reel, clip, m, "#FFFBF4");
    assert.ok(r.ratio < 1.1, `bright moment missed: ${r.ratio} at ${r.at}`);
  });

  it("decodes a real clip to small grey frames", async () => {
    const t = tempDir();
    try {
      const file = join(t.dir, "grey.mp4");
      await run("ffmpeg", ["-hide_banner", "-nostdin", "-y", "-f", "lavfi", "-i", "color=c=white:size=180x320:rate=10:duration=1", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", file]);
      const clip = await loadFrames(file);
      assert.equal(clip.frames.length, 5);
      assert.equal(clip.frames[0].length, 90 * 160);
      assert.ok(regionLum(clip, 0.5, { x: 0, y: 0, w: 1080, h: 1920 }) > 0.95);
      assert.equal(await loadFrames(join(t.dir, "missing.mp4")), null);
    } finally {
      t.cleanup();
    }
  });

  it("gives hard-to-read text the look's backing, and only bare text", () => {
    const fix = nextFix({ problems: [{ kind: "contrast", ratio: 1.2 }], scale: 1 });
    assert.equal(fix.backing, true);
    assert.equal(fix.scale, undefined, "a backing alone, the type keeps its size");
    assert.ok(loadConfig("engine").qa.min_contrast >= 1.5);
    const { look, css } = loadLook("linen");
    assert.ok(look.palette.backing, "Linen has a backing colour");
    assert.match(css, /\.rs-backed \.rs-cap-line/);
    assert.match(css, /\.rs-backed \.rs-section-inner/);
  });
});

describe("works offline", () => {
  it("bundles every font every look uses, with its licence", () => {
    for (const { id } of listLooks().looks) {
      const { look, dir } = loadLook(id);
      assert.deepEqual(validateLook(look, dir), [], id);
      const { fonts } = lookFonts(look, dir);
      for (const role of ["display", "body", "label"]) {
        if (!look.type[role]) continue;
        assert.ok(fonts.some((f) => f.family === look.type[role].family && f.weight === Number(look.type[role].weight ?? 400)), `${id} ${role}`);
      }
      for (const f of fonts) {
        for (const file of Object.values(f.files)) assert.ok(existsSync(file), file);
        assert.match(readFileSync(f.license, "utf8"), /SIL OPEN FONT LICENSE/i);
      }
    }
    const { look, dir } = loadLook("linen");
    assert.ok(validateLook({ ...look, fonts: [{ family: "Nope Sans", weight: 400 }] }, dir).some((p) => p.includes("not in the catalogue")));
  });

  it("has a licence and both subsets for every face in the catalogue", () => {
    for (const fam of fontCatalog().families) {
      assert.match(readFileSync(pluginPath("fonts", fam.license), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/, fam.family);
      for (const face of fam.faces) {
        for (const sub of ["latin", "latin-ext"]) assert.ok(existsSync(pluginPath("fonts", face.files[sub])), `${fam.family} ${face.weight} ${sub}`);
        assert.ok(face.char_width.lower > 0.2 && face.char_width.upper > 0.2);
      }
    }
  });

  it("declares the bundled fonts under their own names, so nothing is fetched", () => {
    const { look, dir } = loadLook("linen");
    const css = fontFaces(look, "assets/fonts", dir);
    assert.equal((css.match(/@font-face/g) || []).length, 4);
    assert.match(css, /font-family: 'RS Inter'/);
    assert.match(css, /url\('assets\/fonts\/inter-latin-500-normal\.woff2'\)/);
    assert.match(css, /unicode-range: U\+0000-00FF/);
    assert.doesNotMatch(css, /googleapis|https?:/);
    const t = tempDir();
    try {
      copyFonts(look, dir, t.dir);
      assert.ok(existsSync(join(t.dir, "inter-latin-500-normal.woff2")) && existsSync(join(t.dir, "eb-garamond-latin-ext-400-italic.woff2")));
    } finally {
      t.cleanup();
    }
  });

  const engineInstalled = existsSync(join(engineDir(), "node_modules", "hyperframes", "package.json"));
  it("loads GSAP from the engine's own copy", { skip: !engineInstalled && "engine not installed here" }, () => {
    const t = tempDir();
    try {
      const src = localGsap(t.dir);
      assert.equal(src, "assets/vendor/gsap.min.js");
      assert.ok(readFileSync(join(t.dir, src), "utf8").length > 50_000);
    } finally {
      t.cleanup();
    }
  });

  it("keeps the safe area the contrast check samples inside the frame", () => {
    const s = safeRect("reels-tiktok");
    assert.ok(s.x0 >= 0 && s.y0 >= 0 && s.x1 <= 1080 && s.y1 <= 1920);
  });
});
