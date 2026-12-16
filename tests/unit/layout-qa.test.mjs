// AC: every reel passes the safe-zone and face checks. These test the checks themselves, and
// that the composer's placement and the checker agree, so a reel the composer calls clear is
// one the checker passes.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { faceZones, inside, safeRect, scaleAt, zoneRect } from "../../scripts/lib/layout.mjs";
import { place } from "../../scripts/stages/compose.mjs";
import { checkElement, nextFix, textOverlaps } from "../../scripts/stages/qa.mjs";
import { loadConfig } from "../../scripts/lib/util.mjs";
import { rng } from "./helpers.mjs";

const safe = safeRect("reels-tiktok");
const face = (t, y = 300) => ({ t, x: 260, y, w: 560, h: 560 });
const reelWith = (faces, camera = [{ t0: 0, t1: 60, s0: 1, s1: 1, ease: "none" }]) => ({
  width: 1080, height: 1920, safe, face_margin: 0.04, origin: { x: 540, y: 580 }, camera, faces, max_words: 4, max_lines: 2,
});

describe("safe zones", () => {
  it("matches the PRD's table: top 220, bottom 420, right 140", () => {
    const zones = loadConfig("safe-zones");
    const p = zones.profiles[zones.default].margins;
    assert.deepEqual([p.top, p.bottom, p.right], [220, 420, 140]);
    assert.deepEqual([safe.y0, safe.y1, safe.x1], [220, 1500, 940]);
  });

  it("keeps every caption and title slot inside the safe area", () => {
    for (const z of ["upper", "middle", "lower-high", "lower"]) {
      const r = zoneRect(z, safe);
      assert.ok(inside({ x: r.x, y: r.y, w: r.w, h: r.h }, safe, 0), `${z} leaves the safe area`);
    }
  });

  it("flags text under the app's buttons", () => {
    const reel = reelWith([face(0)]);
    const el = { start: 1, end: 2 };
    assert.deepEqual(checkElement(el, { x: 200, y: 1300, w: 600, h: 80 }, reel), []);
    assert.equal(checkElement(el, { x: 200, y: 1460, w: 600, h: 80 }, reel)[0].kind, "safe_zone");
    assert.equal(checkElement(el, { x: 400, y: 1300, w: 600, h: 80 }, reel)[0].kind, "safe_zone");
    assert.equal(checkElement(el, { x: 200, y: 180, w: 600, h: 80 }, reel)[0].kind, "safe_zone");
  });
});

describe("face check", () => {
  it("flags text within the 4% margin around the face", () => {
    const reel = reelWith([face(0), face(0.5), face(1), face(1.5)]);
    const el = { start: 0.2, end: 1.2 };
    // Face bottom 860 + 4% of 1920 (76.8) = 936.8.
    assert.deepEqual(checkElement(el, { x: 200, y: 940, w: 600, h: 80 }, reel), []);
    const p = checkElement(el, { x: 200, y: 930, w: 600, h: 80 }, reel);
    assert.equal(p[0].kind, "face");
  });

  it("accounts for the camera zooming in", () => {
    const flat = reelWith([face(0), face(0.5), face(1)]);
    const zoom = reelWith([face(0), face(0.5), face(1)], [{ t0: 0, t1: 2, s0: 1, s1: 1.1, ease: "none" }]);
    const box = { x: 200, y: 945, w: 600, h: 80 };
    const el = { start: 0, end: 1 };
    assert.deepEqual(checkElement(el, box, flat), []);
    assert.equal(checkElement(el, box, zoom)[0]?.kind, "face");
  });

  it("checks the face across the whole time the text is on screen", () => {
    const faces = [face(0), face(0.5), face(1), face(1.5, 520), face(2)];
    const reel = reelWith(faces);
    const box = { x: 200, y: 1000, w: 600, h: 80 };
    assert.deepEqual(checkElement({ start: 0, end: 0.9 }, box, reel), []);
    const p = checkElement({ start: 0, end: 1.6 }, box, reel);
    assert.equal(p[0].kind, "face");
    assert.equal(p[0].at, 1.5);
  });

  it("flags captions with too many words or lines", () => {
    const reel = reelWith([face(0, 200)]);
    const words = Array.from({ length: 5 }, (_, i) => ({ id: `w${i}`, start: i * 0.2 }));
    const kinds = checkElement({ start: 0, end: 1, words, size: 60 }, { x: 200, y: 1200, w: 600, h: 240 }, reel).map((p) => p.kind);
    assert.ok(kinds.includes("words") && kinds.includes("lines"));
  });
});

describe("composer and checker agree", () => {
  it("places text the checker then finds clear, over moving faces and zooms", () => {
    const r = rng(42);
    for (let trial = 0; trial < 60; trial++) {
      const faces = [];
      for (let t = 0; t <= 6; t += 0.5) faces.push({ t, x: 180 + r() * 200, y: 200 + r() * 420, w: 480 + r() * 160, h: 480 + r() * 160 });
      const camera = [{ t0: 0, t1: 3, s0: 1, s1: 1 + r() * 0.08, ease: "none" }, { t0: 3, t1: 6, s0: 1.04, s1: 1.1, ease: "power2.out" }];
      const reel = reelWith(faces, camera);
      const start = r() * 4;
      const end = start + 0.6 + r() * 1.5;
      const zones = faceZones(faces, camera, reel.origin, reel.face_margin, start, end, { canvas: { width: 1080, height: 1920 } });
      const height = 70 + r() * 160;
      const spot = place({ prefs: ["lower", "upper", "middle"], start, end, size: () => ({ width: 700, height, exact: true }), zones, safe, occupied: [] });
      if (!spot.clear) continue;
      const problems = checkElement({ start, end }, spot.box, reel);
      assert.deepEqual(problems, [], `trial ${trial}: composer said clear, checker found ${JSON.stringify(problems)}`);
    }
  });

  it("evaluates the camera's zoom continuously", () => {
    const cam = [{ t0: 0, t1: 1, s0: 1, s1: 1.1, ease: "none" }, { t0: 1, t1: 2, s0: 1.1, s1: 1.1, ease: "none" }];
    assert.equal(scaleAt(cam, 0.5).toFixed(3), "1.050");
    assert.equal(scaleAt(cam, 5), 1.1);
  });
});

describe("fixes", () => {
  it("asks for more room each round, then smaller type", () => {
    const fail = { problems: [{ kind: "face" }], scale: 1 };
    const f1 = nextFix(fail, {});
    assert.equal(f1.clearance, 12);
    assert.equal(f1.scale, undefined);
    const f2 = nextFix(fail, f1);
    assert.equal(f2.clearance, 24);
    assert.equal(f2.scale, 0.88);
    const f3 = nextFix({ problems: [{ kind: "lines" }], scale: 1 }, {});
    assert.equal(f3.scale, 0.88);
  });

  it("treats extra room as a preference when space is tight", () => {
    // The face covers everything but a 110 px strip at the bottom of the safe area.
    const zones = [{ t: 0, x: 0, y: 0, w: 1080, h: safe.y1 - 110 }];
    const size = () => ({ width: 400, height: 60, exact: true });
    const spot = place({ prefs: ["lower"], start: 0, end: 1, size, zones, safe, occupied: [], override: { clearance: 36 } });
    assert.equal(spot.clear, true, "fits once the extra room is let go");
    assert.ok(spot.box.y >= safe.y1 - 110);
  });

  it("assumes the composer's typical face where no face was found", () => {
    // Faces only at the ends; the typical face is low in the frame. A caption at 30 s, far from
    // any face sample, must be checked against the typical face, as the composer placed it.
    const reel = { ...reelWith([face(0, 300), face(60, 300)]), typical_face: { x: 260, y: 1100, w: 560, h: 560 } };
    const el = { start: 30, end: 31 };
    assert.equal(checkElement(el, { x: 200, y: 1200, w: 600, h: 80 }, reel)[0]?.kind, "face");
    assert.deepEqual(checkElement(el, { x: 200, y: 400, w: 600, h: 80 }, reel), []);
  });

  it("slides text sideways only when no centred spot is clear", () => {
    // Two people: one face on the right half of every row of the safe area, so every centred
    // spot touches it, but the left side is free.
    const zones = [{ t: 0, x: 600, y: 0, w: 480, h: 1920 }];
    const size = () => ({ width: 400, height: 80, exact: true });
    const spot = place({ prefs: ["lower"], start: 0, end: 1, size, zones, safe, occupied: [] });
    assert.equal(spot.clear, true);
    assert.ok(spot.box.x + spot.box.w <= 600 - 2, "kept left of the face");
    assert.ok(inside(spot.box, safe), "still inside the safe area");
    // With a centred spot free, it stays centred.
    const centred = place({ prefs: ["lower"], start: 0, end: 1, size, zones: [{ t: 0, x: 600, y: 0, w: 480, h: 900 }], safe, occupied: [] });
    assert.equal(centred.box.x + centred.box.w / 2, 540);
    // And not at all when asked not to.
    const fixed = place({ prefs: ["lower"], start: 0, end: 1, size, zones, safe, occupied: [], slide: false });
    assert.equal(fixed.clear, false);
  });

  it("makes the title give way when it overlaps a caption", () => {
    const results = [
      { id: "cap-1", type: "caption", box: { x: 0, y: 0, w: 100, h: 50 }, problems: [] },
      { id: "ttl-hook", type: "title", box: { x: 50, y: 20, w: 100, h: 50 }, problems: [] },
    ];
    textOverlaps(results, new Map([["cap-1", { start: 0, end: 2 }], ["ttl-hook", { start: 1, end: 3 }]]));
    assert.equal(results[0].problems.length, 0);
    assert.equal(results[1].problems[0].kind, "text");
  });
});
