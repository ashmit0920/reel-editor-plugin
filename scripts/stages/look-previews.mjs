// Look previews: every look shown on a frame of the person's own video, with their own words as
// the opening line and a caption, side by side in one picture. They choose by seeing, not by name.
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { displayText } from "../lib/captions.mjs";
import { hf } from "../lib/hf.mjs";
import { safeRect } from "../lib/layout.mjs";
import { listLooks, loadLook } from "../lib/look.mjs";
import { ffmpeg } from "../lib/media.mjs";
import { Project } from "../lib/project.mjs";
import { ensureDir, loadConfig, readJson, round, UserError, writeText } from "../lib/util.mjs";
import { copyFonts, cssVars, fontFaces, localGsap, place } from "./compose.mjs";

const W = 1080;
const H = 1920;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** A moment with a typical-sized face, away from the very start and end. */
export function previewMoment(faces, duration) {
  const mid = (faces.boxes || []).filter((b) => b.t > duration * 0.2 && b.t < duration * 0.8);
  if (!mid.length) return { t: round(duration / 2, 2), face: null };
  const sizes = mid.map((b) => b.w).sort((a, b) => a - b);
  const typical = sizes[Math.floor(sizes.length / 2)];
  const pick = mid.reduce((a, b) => (Math.abs(b.w - typical) < Math.abs(a.w - typical) ? b : a));
  return { t: round(pick.t, 2), face: pick };
}

/** Their words for the preview: the opening line (from the plan, else their first sentence) and one caption. */
export function previewWords(words, plan, maxHook = 8, capWords = 3) {
  const sentence = [];
  for (const w of words) {
    sentence.push(w.text);
    if (/[.!?]$/.test(w.text) || sentence.length >= maxHook) break;
  }
  const hook = plan?.hook?.text || sentence.join(" ").replace(/[,;:]$/, "");
  const start = Math.min(words.length - 1, Math.max(0, Math.floor(words.length / 3)));
  const cap = words.slice(start, start + Math.max(1, Math.min(3, capWords)));
  const em = cap.reduce((a, b) => (b.text.replace(/\W/g, "").length > a.text.replace(/\W/g, "").length ? b : a), cap[0]);
  return { hook, caption: cap.map((w) => ({ text: w.text, em: w === em })) };
}

export async function lookPreviews(projectDir) {
  const project = Project.open(projectDir);
  if (!project.stageDone("transcribe")) throw new UserError("I need to listen to your clip before I can show the looks on it.", { code: "not_transcribed" });
  const looks = listLooks().looks;
  const dir = ensureDir(project.file("previews"));
  const comp = join(dir, "comp");
  rmSync(comp, { recursive: true, force: true });
  ensureDir(join(comp, "assets"));

  // The frame: the reel's own framing, at a moment with a typical-sized face.
  const faces = readJson(project.file("work", "faces.json"), { boxes: [] });
  const duration = project.meta.proxy.duration;
  const { t, face } = previewMoment(faces, duration);
  await ffmpeg(["-v", "error", "-ss", String(t), "-i", project.file("work", "proxy.mp4"), "-frames:v", "1", "-q:v", "2", "-y", join(comp, "assets", "frame.jpg")]);

  const words = readJson(project.file("transcript.json")).words;
  const plan = existsSync(project.file("plan.json")) ? readJson(project.file("plan.json")) : null;
  const margin = loadConfig("engine").qa.face_margin * W;
  // The speaker's face at that moment, and anyone else in shot then.
  const near = (faces.others || []).filter((o) => Math.abs(o.t - t) <= 0.3);
  const zones = [...(face ? [face] : []), ...near].map((f) => ({ t: 0, x: f.x - margin, y: f.y - margin, w: f.w + 2 * margin, h: f.h + 2 * margin }));
  const safe = safeRect(project.meta.safe_profile);

  const faceCss = [];
  const blocks = [];
  for (const [i, entry] of looks.entries()) {
    const { look, css, dir: lookDir } = loadLook(entry.id);
    const base = `assets/look-${i}`;
    if (existsSync(join(lookDir, "assets"))) cpSync(join(lookDir, "assets"), join(comp, base), { recursive: true, filter: (f) => !/\.(txt|md)$/i.test(f) });
    copyFonts(look, lookDir, join(comp, "assets", "fonts"));
    faceCss.push(fontFaces(look, "assets/fonts", lookDir));
    const sample = previewWords(words, plan, look.titles.hook.max_words, look.captions.words_per_group.max);
    const occupied = [];
    const capSize = look.type.caption_size;
    const capText = sample.caption.map((w) => displayText(w.text, look)).join(" ");
    const cap = place({ prefs: look.captions.zones, start: 0, end: 1, size: () => ({ width: Math.min(820, capText.length * capSize * 0.56), height: capSize * 1.3 + 16, exact: false }), zones, safe, occupied });
    occupied.push({ start: 0, end: 1, box: cap.box });
    const hookLines = Math.ceil((sample.hook.length * look.type.title_size * 0.46) / 700);
    const hook = place({ prefs: look.titles.hook.zones, start: 0, end: 1, size: (sc) => ({ width: 820 * sc, height: (hookLines * look.type.title_size * 1.1 + 66) * sc, exact: false }), scales: [1, 0.85, 0.72], zones, safe, occupied });
    const spans = sample.caption.map((w) => `<span class="rs-w${w.em ? " rs-em" : ""}">${esc(displayText(w.text, look))}</span>`).join(" ");
    const scope = `#look-${i}`;
    blocks.push(`
    <div id="look-${i}" class="clip" data-start="${i}" data-duration="1" data-track-index="0" style="position:absolute;inset:0;${cssVars(look, capSize)}">
      <img src="assets/frame.jpg" style="position:absolute;inset:0;width:${W}px;height:${H}px;object-fit:cover" />
      <style>${scope} { ${css.replace(/<\/style/gi, "")} }</style>
      <div class="rs-title" style="position:absolute;left:${hook.box.x}px;width:${hook.box.w}px;top:${hook.box.y}px;height:${hook.box.h}px;display:flex;align-items:center;justify-content:center;text-align:center">
        <div class="rs-hook-card"${hook.scale !== 1 ? ` style="zoom:${hook.scale}"` : ""}><div class="rs-hook-text">${esc(sample.hook)}</div></div>
      </div>
      <div class="rs-cap" style="position:absolute;left:${cap.box.x + cap.box.w / 2 - (safe.x1 - safe.x0) / 2}px;width:${safe.x1 - safe.x0}px;top:${cap.box.y}px;height:${cap.box.h}px;display:flex;align-items:center;justify-content:center;text-align:center">
        <div class="rs-cap-line">${spans}</div>
      </div>
      <div style="position:absolute;left:40px;top:60px;padding:10px 26px;border-radius:999px;background:rgba(0,0,0,0.55);color:#fff;font:600 34px/1.2 system-ui,sans-serif">${esc(look.meta.name)}</div>
    </div>`);
  }
  const gsapSrc = localGsap(comp);
  writeText(
    join(comp, "index.html"),
    `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="icon" href="data:," />
    <script src="${gsapSrc}"></script>
    <style>
${faceCss.join("\n")}
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${looks.length}" data-width="${W}" data-height="${H}">${blocks.join("")}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`,
  );

  const shots = join(dir, ".shots");
  rmSync(shots, { recursive: true, force: true });
  const at = looks.map((_, i) => round(i + 0.5, 2));
  const res = await hf(["snapshot", "--at", at.join(","), "--no-end", "-o", shots, "--json"], { cwd: comp, json: true, check: false });
  const frames = (res.data?.frames || []).sort((a, b) => a.time - b.time);
  if (frames.length < looks.length) throw new UserError("I couldn't make the look previews.", { code: "previews_failed" });
  const out = [];
  for (const [i, entry] of looks.entries()) {
    const dest = join(dir, `${entry.id}.jpg`);
    await ffmpeg(["-v", "error", "-i", frames[i].path, "-vf", "scale=540:960", "-q:v", "3", "-y", dest]);
    out.push({ id: entry.id, name: entry.name, mood: entry.mood, picture: dest });
  }
  // All looks side by side, at most four to a row.
  const sheet = join(dir, "looks.jpg");
  const cols = Math.min(4, out.length);
  const inputs = out.flatMap((o) => ["-i", o.picture]);
  const filter = out.length === 1 ? "[0]copy" : `${out.map((_, i) => `[${i}]`).join("")}xstack=inputs=${out.length}:layout=${out.map((_, i) => `${(i % cols) * 540}_${Math.floor(i / cols) * 960}`).join("|")}:fill=black`;
  await ffmpeg(["-v", "error", ...inputs, "-filter_complex", filter, "-q:v", "3", "-y", sheet]);
  for (const f of readdirSync(shots)) rmSync(join(shots, f), { recursive: true, force: true });
  return { looks: out, sheet, frame_at: t };
}
