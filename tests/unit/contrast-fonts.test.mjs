// AC: captions can be read on any picture, and a reel needs nothing from the internet to look
// right. These test the contrast measure and its fix, the bundled fonts and the local GSAP.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { contrastRatio, hexLum, loadFrames, regionLum } from "../../scripts/lib/contrast.mjs";
import { loadLook, validateLook } from "../../scripts/lib/look.mjs";
import { safeRect } from "../../scripts/lib/layout.mjs";
import { TimeMap } from "../../scripts/lib/timemap.mjs";
import { loadConfig, run } from "../../scripts/lib/util.mjs";
import { engineDir } from "../../scripts/lib/hf.mjs";
import { fontFaces, localGsap } from "../../scripts/stages/compose.mjs";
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
    // Dark frame with a white strip covering 30% of the box: the 80th percentile sees it.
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
  it("bundles every font a look uses, with its licence", () => {
    const { look, dir } = loadLook("linen");
    assert.deepEqual(validateLook(look, dir), []);
    const families = new Set(look.fonts.map((f) => f.family));
    assert.ok(families.has(look.type.display.family) && families.has(look.type.body.family));
    for (const f of look.fonts) {
      for (const file of Object.values(f.files)) assert.ok(existsSync(join(dir, "assets", file)), file);
      assert.match(readFileSync(join(dir, "assets", f.license), "utf8"), /SIL OPEN FONT LICENSE/i);
    }
    assert.ok(validateLook({ ...look, fonts: [{ family: "X", face: "X", files: { latin: "fonts/nope.woff2" } }] }, dir).some((p) => p.includes("missing")));
  });

  it("declares the bundled fonts under their own names, so nothing is fetched", () => {
    const { look } = loadLook("linen");
    const css = fontFaces(look);
    assert.equal((css.match(/@font-face/g) || []).length, 4);
    assert.match(css, /font-family: 'Linen Inter'/);
    assert.match(css, /url\('assets\/look\/fonts\/inter-latin-500-normal\.woff2'\)/);
    assert.match(css, /unicode-range: U\+0000-00FF/);
    assert.doesNotMatch(css, /googleapis|https?:/);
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
