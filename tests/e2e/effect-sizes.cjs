// Measures every effect as a browser draws it, in every built-in look, against the room it says it
// needs (effect.json "size"): the composer and the checker both rely on that being true.
//   node tests/e2e/effect-sizes.cjs [--fix]     --fix writes the sizes that were measured
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
(async () => {
  const root = path.join(__dirname, "..", "..");
  const fx = await import(path.join(root, "scripts/lib/effects.mjs"));
  const { loadLook, listLooks } = await import(path.join(root, "scripts/lib/look.mjs"));
  const { cssVars, fontFaces, localGsap } = await import(path.join(root, "scripts/stages/compose.mjs"));
  const { mkdtempSync, rmSync, writeFileSync, readFileSync } = fs;
  const { copyFonts } = await import(path.join(root, "scripts/stages/compose.mjs"));
  const dir = mkdtempSync(path.join(require("node:os").tmpdir(), "fx-size-"));
  const gsap = localGsap(dir);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  let bad = 0;
  const seen = new Map();
  for (const { id: lookId } of listLooks().looks.filter((l) => l.builtin)) {
    const { look, dir: lookDir } = loadLook(lookId);
    copyFonts(look, lookDir, path.join(dir, "fonts"));
    const parts = fx.listEffects().filter((e) => !fx.FULL_FRAME.has(e.role)).map((e, i) => {
      const f = fx.effectFile(e, { compId: `fx-${i}`, text: e.text?.example, look, vars: cssVars(look, 60), seconds: e.seconds, box: { left: 140, width: 800, y: 700, h: 400 } });
      return { e, i, html: f.replace(/<\/?template>/g, "").replace(/#root/g, `[data-composition-id="fx-${i}"]`).replace('id="root"', "").replace("const tl =", "var tl =") };
    });
    const file = path.join(dir, `${lookId}.html`);
    writeFileSync(file, `<!doctype html><meta charset="utf-8"><script src="${gsap}"></script><style>${fontFaces(look, "fonts", lookDir)} *{margin:0;padding:0;box-sizing:border-box}</style><script>window.__timelines={}</script>${parts.map((p) => p.html).join("\n")}`);
    await page.goto(`file://${file}`);
    await page.evaluate(() => document.fonts.ready);
    for (const { e, i } of parts) {
      const m = await page.evaluate(({ id, at }) => {
        window.__timelines[id].seek(at);
        const r = document.getElementById(`${id}-in`).getBoundingClientRect();
        return { w: r.width, h: r.height };
      }, { id: `fx-${i}`, at: e.seconds * 0.75 });
      const says = fx.effectSize(e, e.text?.example, look, 800)(1);
      const k = seen.get(e.id) || { w: -999, h: -999, notes: [] };
      seen.set(e.id, { w: Math.max(k.w, m.w - says.width), h: Math.max(k.h, m.h - says.height), notes: [...k.notes, `${lookId} ${Math.round(m.w)}x${Math.round(m.h)} of ${Math.round(says.width)}x${Math.round(says.height)}`] });
    }
  }
  for (const [id, k] of seen) {
    const e = fx.loadEffect(id);
    const low = k.w > 4 || k.h > 4;
    const high = k.w < -60 || k.h < -50;
    if (low) bad++;
    if (low || high) console.log(`${low ? "TOO SMALL" : "roomy    "} ${id}: ${k.notes.join(", ")}`);
    if (process.argv.includes("--fix") && (low || high)) {
      const file = path.join(e.dir, "effect.json");
      const j = JSON.parse(readFileSync(file, "utf8"));
      const up = (v) => Math.ceil(v / 10) * 10;
      const [a, b] = j.size.w ? ["w", "h"] : ["pad_w", "pad_h"];
      j.size[a] = Math.max(0, up((j.size[a] ?? 80) + k.w));
      j.size[b] = Math.max(0, up((j.size[b] ?? 60) + k.h));
      writeFileSync(file, `${JSON.stringify(j, null, 2)}\n`);
    }
  }
  console.log(`${seen.size} effects in 4 looks, ${bad} need more room than they say`);
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(bad && !process.argv.includes("--fix") ? 1 : 0);
})();
