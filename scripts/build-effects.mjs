#!/usr/bin/env node
// Makes the effects board: a short looping preview and a still for every effect, and
// effects/manifest.json, the list the board and the studio page read. For maintainers; the
// results ship with the plugin.
//   node scripts/build-effects.mjs            only what changed since last time
//   node scripts/build-effects.mjs --all      everything
//   node scripts/build-effects.mjs <id> …     these effects
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { BASE_CSS, effectFile, effectSize, effectsDir, effectSummary, EFFECT_GROUPS, FULL_FRAME, listEffects } from "./lib/effects.mjs";
import { hf } from "./lib/hf.mjs";
import { loadLook } from "./lib/look.mjs";
import { ffmpeg } from "./lib/media.mjs";
import { ensureDir, pluginPath, readJson, round, writeJson, writeText } from "./lib/util.mjs";
import { copyFonts, cssVars, fontFaces, localGsap } from "./stages/compose.mjs";

const W = 1080;
const H = 1920;
const GAP = 0.4;
const PER_VIDEO = 10;
// One built-in look per group, so the board shows effects taking on different looks.
const LOOK = { creators: "sticker", coaches: "linen", youtube: "marquee", brands: "linen", niches: "mono" };
const PREVIEW_VERSION = 1;

/** Changes to anything an effect's preview is drawn from change its stamp. */
export function effectStamp(e) {
  const files = ["effect.json", "effect.html"].map((f) => readFileSync(join(e.dir, f), "utf8"));
  const look = loadLook(LOOK[e.group]).look;
  return createHash("sha1").update([PREVIEW_VERSION, BASE_CSS, JSON.stringify([look.palette, look.type]), ...files].join("\n")).digest("hex").slice(0, 12);
}

const seconds = (e) => Math.min(3.6, Math.max(FULL_FRAME.has(e.role) && e.role === "transition" ? 1.6 : 0, e.seconds ?? 3));

/** Our own drawn stand-in for a person talking: no footage, no one's likeness. */
function scene(i, variant) {
  const [a, b, skin, top] = variant ? ["#54605c", "#26302e", "#a9785a", "#6b4a42"] : ["#8d7a69", "#3c332c", "#c99a7c", "#4a5a63"];
  return `<div style="position:absolute;inset:0;background:radial-gradient(circle at 70% 18%, ${a}, ${b} 78%)">
        <div style="position:absolute;left:${variant ? 60 : 760}px;top:240px;width:230px;height:620px;border-radius:24px;background:rgba(255,240,215,0.14)"></div>
        <div style="position:absolute;left:150px;top:1010px;width:780px;height:1100px;border-radius:360px 360px 0 0;background:${top}"></div>
        <div style="position:absolute;left:455px;top:850px;width:170px;height:260px;border-radius:80px;background:${skin};filter:brightness(0.88)"></div>
        <div style="position:absolute;left:372px;top:400px;width:336px;height:300px;border-radius:170px 170px 60px 60px;background:#2c211b"></div>
        <div style="position:absolute;left:400px;top:470px;width:280px;height:400px;border-radius:140px 140px 150px 150px;background:${skin}"></div>
      </div>`;
}

async function makeVideo(list, dir) {
  const comp = join(dir, "comp");
  rmSync(comp, { recursive: true, force: true });
  ensureDir(join(comp, "compositions"));
  const gsap = localGsap(comp);
  const faces = new Map();
  let at = 0;
  const hosts = [];
  const scenes = [];
  const spans = [];
  for (const [i, e] of list.entries()) {
    const { look, dir: lookDir } = loadLook(LOOK[e.group]);
    if (!faces.has(LOOK[e.group])) {
      copyFonts(look, lookDir, join(comp, "assets", "fonts"));
      faces.set(LOOK[e.group], fontFaces(look, "assets/fonts", lookDir));
    }
    const len = seconds(e);
    const fx = e.role === "transition" ? e.seconds : len;
    const fxAt = e.role === "transition" ? round(at + (len - fx) / 2, 3) : at;
    const id = `fx-${i}`;
    const text = e.text?.example;
    const size = effectSize(e, text, look, 800)(1);
    writeText(join(comp, "compositions", `${id}.html`), effectFile(e, { compId: id, text, look, vars: cssVars(look, look.type.caption_size), seconds: fx, box: { left: 140, width: 800, y: 1230 - size.height / 2, h: size.height } }));
    const block = (start, dur, v) => scenes.push(`      <div id="sc-${i}-${v}" class="clip" data-start="${round(start, 3)}" data-duration="${round(dur, 3)}" data-track-index="0" style="position:absolute;inset:0">${scene(i, v)}</div>`);
    if (e.role === "transition") {
      block(at, len / 2, 0);
      block(at + len / 2, len / 2 + GAP, 1);
    } else block(at, len + GAP, i % 2);
    hosts.push(`      <div id="${id}" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${round(fxAt, 3)}" data-duration="${round(fx, 3)}" data-track-index="1" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`);
    spans.push({ e, at, len, still: e.role === "transition" ? fxAt + fx * 0.42 : at + Math.min(len * 0.72, len - 0.4) });
    at = round(at + len + GAP, 3);
  }
  writeText(join(comp, "index.html"), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Effects</title>
    <link rel="icon" href="data:," />
    <script src="${gsap}"></script>
    <style>
${[...faces.values()].join("\n")}
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${at}" data-width="${W}" data-height="${H}">
${scenes.join("\n")}
${hosts.join("\n")}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`);
  const lint = await hf(["lint", "--json"], { cwd: comp, json: true, check: false });
  const errors = (lint.data?.findings || []).filter((f) => f.severity === "error");
  if (errors.length) throw new Error(`lint: ${JSON.stringify(errors, null, 1).slice(0, 3000)}`);
  const out = join(dir, "all.mp4");
  await hf(["render", "--quality", "draft", "-o", out, "--workers", "3"], { cwd: comp });
  for (const { e, at: start, len, still } of spans) {
    await ffmpeg(["-v", "error", "-ss", String(start), "-i", out, "-t", String(len), "-an", "-vf", "scale=360:640:flags=lanczos,fps=24", "-c:v", "libx264", "-preset", "veryslow", "-crf", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(e.dir, "preview.mp4")]);
    await ffmpeg(["-v", "error", "-ss", String(round(still, 2)), "-i", out, "-frames:v", "1", "-vf", "scale=360:640:flags=lanczos", "-q:v", "5", join(e.dir, "preview.jpg")]);
  }
}

export function manifest(effects = listEffects()) {
  return { schema: 1, groups: EFFECT_GROUPS, effects: effects.map((e) => ({ ...effectSummary(e), preview: `${e.id}/preview.mp4`, still: `${e.id}/preview.jpg`, stamp: effectStamp(e) })) };
}

/** The board as one page that opens with a double click: no server, nothing online. */
export function boardPage(m) {
  // Pages opened as files can't load modules, so the shared code goes in the page itself.
  const js = readFileSync(pluginPath("studio", "board.js"), "utf8").replace(/^export /gm, "");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Reel Studio effects</title>
    <link rel="stylesheet" href="../studio/tokens.css" />
    <link rel="stylesheet" href="../studio/studio.css" />
  </head>
  <body>
    <main class="wrap">
      <div class="lead">
        <h1>Effects board</h1>
        <p class="soft">${m.effects.length} moving pieces for your reels. Copy one and paste it to Claude while you're making a reel; it takes on the colours and lettering of your look.</p>
      </div>
      <div id="board"></div>
    </main>
    <script>
${js}
const manifest = ${JSON.stringify(m).replace(/</g, "\\u003c")};
renderBoard(document.getElementById("board"), manifest, "", async (e) => {
  const ok = await copyText(e.tag);
  toast(ok ? "Copied. Paste it to Claude: " + e.tag : "Type this to Claude: " + e.tag);
});
    </script>
  </body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const ids = args.filter((a) => !a.startsWith("--"));
  const file = join(effectsDir(), "manifest.json");
  const before = new Map((readJson(file, { effects: [] }).effects || []).map((e) => [e.id, e.stamp]));
  const all = listEffects();
  const todo = all.filter((e) => (ids.length ? ids.includes(e.id) : args.includes("--all") || before.get(e.id) !== effectStamp(e) || !existsSync(join(e.dir, "preview.mp4"))));
  const tmp = mkdtempSync(join(tmpdir(), "rs-effects-"));
  try {
    for (let i = 0; i < todo.length; i += PER_VIDEO) {
      const part = todo.slice(i, i + PER_VIDEO);
      const t0 = Date.now();
      await makeVideo(part, tmp);
      console.log(`${part.map((e) => e.id).join(", ")}: ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  } finally {
    if (process.env.KEEP_TMP) console.log(tmp);
    else rmSync(tmp, { recursive: true, force: true });
  }
  writeJson(file, manifest());
  writeText(join(effectsDir(), "board.html"), boardPage(manifest()));
  const bytes = all.filter((e) => existsSync(join(e.dir, "preview.mp4"))).reduce((n, e) => n + statSync(join(e.dir, "preview.mp4")).size + statSync(join(e.dir, "preview.jpg")).size, 0);
  console.log(`${all.length} effects, ${todo.length} previews made, ${(bytes / 1e6).toFixed(1)} MB in ${dirname(file)}`);
}
