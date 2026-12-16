// The in-chat flow, walked through the command line exactly as skills/reel-studio/SKILL.md tells
// Claude to: every step, then every change offered after the video exists (Shorter, Bigger
// captions, Warmer colours, Save as my look, Different opening line, a look made with the look
// builder, Less sound). Each change must show in the result, the video must be remade, and the
// original must stay untouched throughout.
//   node tests/e2e/flow.mjs [clip]        (default: tests/clips/short-clip.mp4)
// Videos are made at final quality, as in the real flow (delivery refuses a draft).
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pluginPath, readJson, sha256File } from "../../scripts/lib/util.mjs";

const clip = process.argv[2] || pluginPath("tests", "clips", "short-clip.mp4");
if (!existsSync(clip)) {
  console.log(`No clip at ${clip}. Run tests/clips/fetch.sh first.`);
  process.exit(2);
}
const home = mkdtempSync(join(tmpdir(), "rs-flow-"));
const env = { ...process.env, REEL_STUDIO_HOME: home };
const steps = [];
let failed = 0;

/** Run one studio command the way a skill does: JSON in, JSON out, never a stack trace. */
function rs(...args) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [pluginPath("scripts", "rs.mjs"), ...args], { env, encoding: "utf8", maxBuffer: 64 << 20 });
  let out;
  try {
    out = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  } catch {
    out = { ok: false, error: `not JSON: ${r.stdout.slice(0, 200)} ${r.stderr.slice(-300)}` };
  }
  steps.push({ cmd: args.filter((a) => !String(a).startsWith(home)).join(" "), ok: out.ok, s: Math.round((Date.now() - t0) / 100) / 10 });
  if (!out.ok) throw new Error(`${args[0]} failed: ${out.error} ${out.hint || ""}`);
  return out;
}

function check(name, cond, detail = "") {
  console.log(`${cond ? "ok  " : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!cond) failed++;
}

const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0);

try {
  // 1. Find the clip.
  const ws = rs("init-workspace").workspace;
  const inbox = join(ws, "Inbox", basename(clip));
  copyFileSync(clip, inbox);
  const before = await sha256File(inbox);
  const found = rs("inbox");
  check("the clip shows in the Inbox", found.clips.some((c) => c.name === basename(clip) && c.new));
  const { project } = rs("ingest", inbox, "--name", "flow walk");
  const P = ["--project", project];

  // 2. Get ready and listen.
  rs("normalise", ...P);
  rs("transcribe", ...P);
  const cuts = rs("cuts", ...P);
  const words = rs("words", ...P);
  check("the words come back for Claude to read", typeof words.text === "string" && words.text.length > 20);

  // 3. Pick a look (before the cut: the look carries the pace to recommend).
  const looks = rs("looks").looks;
  check("all four looks are offered, in order", ["linen", "sticker", "mono", "marquee"].every((id, i) => looks[i]?.id === id), looks.map((l) => l.id).join(", "));
  const firstPreviews = rs("look-previews", ...P);
  check("every look is previewed on their own frame", firstPreviews.looks.length === 4 && existsSync(firstPreviews.sheet));
  rs("look", "linen", ...P);
  const recommended = readJson(join(project, "look.json")).pacing.default_cut_mode;
  check("the look recommends a cut", ["tight", "natural", "keep"].includes(recommended), recommended);

  // 4. Cut review: Claude's judgement (none needed here), then the look's recommendation.
  rs("cuts", ...P, "--judgement", JSON.stringify({ extra: [], restore: [] }));
  check("each cut choice reports its length", ["tight", "natural", "keep"].every((m) => cuts.modes?.[m]?.after_s > 0), ["tight", "natural", "keep"].map((m) => `${m} ${cuts.modes?.[m]?.after_s}s`).join(", "));
  const natural = rs("cut", ...P, "--mode", recommended);

  // 5. Plan, written the way Claude writes it (start from the draft, then judgement).
  rs("plan", ...P, "--draft", "--force");
  const plan = readJson(join(project, "plan.json"));
  const kept = readJson(join(project, "edl.json")).words.filter((w) => /^[a-z]{5,}$/i.test(w.text.replace(/[^a-z]/gi, "")));
  plan.hook = { text: "the one thing nobody tells you", show: true };
  plan.highlights = kept.filter((_, i) => i % 6 === 2).slice(0, 3).map((w) => w.id);
  plan.end_card = { text: "save this for later", show: true };
  plan.post_caption = "A short test of the whole studio.";
  plan.drafted_by = "claude";
  writeFileSync(join(project, "plan.json"), JSON.stringify(plan, null, 2));
  const checked = rs("plan", ...P);
  check("Claude's plan passes the plan check", (checked.problems || []).length === 0, (checked.problems || []).join("; "));
  const prev = rs("preview", ...P);
  check("the preview sheet is made", existsSync(join(project, "preview", "sheet.jpg")), prev.sheet || "");

  // 6. Make the video.
  const make = (label) => {
    const q = rs("qa", ...P);
    check(`${label}: layout check passes`, q.passed, JSON.stringify(q.failing || []).slice(0, 200));
    const v = rs("render", ...P);
    const d = rs("deliver", ...P);
    check(`${label}: video, subtitles and cover delivered`, d.files.some((f) => f.endsWith(".mp4")) && d.files.some((f) => f.endsWith(".srt")) && d.files.some((f) => f.endsWith(".jpg")));
    check(`${label}: original untouched`, d.original_intact === true);
    return { video: v.video, reel: readJson(join(project, "comp", "reel.json")), look: readJson(join(project, "look.json")) };
  };
  const first = make("first video");
  const firstTime = mtime(first.video);

  // 7. Changes after the video exists.
  // Shorter: Natural -> Tight; word ids may be gone, so the plan is checked and fixed.
  rs("cut", ...P, "--mode", "tight");
  let again = rs("plan", ...P);
  if ((again.problems || []).length) {
    const p = readJson(join(project, "plan.json"));
    const keep = new Set(readJson(join(project, "edl.json")).words.map((w) => w.id));
    p.highlights = p.highlights.filter((id) => keep.has(id));
    p.titles = (p.titles || []).filter((t) => keep.has(t.at));
    p.zooms = (p.zooms || []).filter((z) => keep.has(z.at));
    writeFileSync(join(project, "plan.json"), JSON.stringify(p, null, 2));
    again = rs("plan", ...P);
  }
  check("Shorter: plan fixed after the tighter cut", (again.problems || []).length === 0, (again.problems || []).join("; "));
  const shorter = make("Shorter");
  check("Shorter: the reel is shorter (or already as tight as it goes)", shorter.reel.duration <= first.reel.duration, `${first.reel.duration}s -> ${shorter.reel.duration}s, natural cut ${natural.after_s}s`);
  check("Shorter: the video was remade", mtime(shorter.video) > firstTime);

  // Bigger captions.
  rs("tweak", "bigger-captions", ...P);
  const bigger = make("Bigger captions");
  check("Bigger captions: captions are bigger", bigger.look.type.caption_size > shorter.look.type.caption_size && Math.max(...bigger.reel.captions.map((c) => c.size)) > Math.max(...shorter.reel.captions.map((c) => c.size)), `${shorter.look.type.caption_size} -> ${bigger.look.type.caption_size}`);

  // Change the style: warmer colours.
  rs("tweak", "warmer-colours", ...P);
  const warmer = make("Warmer colours");
  check("Warmer colours: the highlight changed and is in the layout", warmer.look.palette.highlight !== bigger.look.palette.highlight && readFileSync(join(project, "comp", "compositions", "captions.html"), "utf8").includes(warmer.look.palette.highlight), `${bigger.look.palette.highlight} -> ${warmer.look.palette.highlight}`);

  // Save as my look: the reel's look with its changes, ready for the next reel.
  const saved = rs("save-look", "--name", "Warm Linen", ...P);
  check("Save as my look: saved under the name given", saved.look === "warm-linen" && existsSync(join(ws, "Looks", "warm-linen", "look.json")));
  check("Save as my look: described in plain words", saved.description === "Based on Linen, with bigger captions and warmer colours.", saved.description);
  const savedLook = readJson(join(ws, "Looks", "warm-linen", "look.json"));
  check("Save as my look: it keeps the changes", savedLook.type.caption_size === warmer.look.type.caption_size && savedLook.palette.highlight === warmer.look.palette.highlight);
  check("Save as my look: offered next time, after the four", rs("looks").looks.findIndex((l) => l.id === "warm-linen") === 4);

  // Different opening line.
  const p2 = readJson(join(project, "plan.json"));
  p2.hook.text = "your phone is more than enough";
  writeFileSync(join(project, "plan.json"), JSON.stringify(p2, null, 2));
  check("Different opening line: plan accepted", (rs("plan", ...P).problems || []).length === 0);
  const hook = make("Different opening line");
  check("Different opening line: the new line is on screen", hook.reel.titles.find((t) => t.kind === "hook")?.text === p2.hook.text);

  // Swap look to one made with the look builder (study the person's reels, then a spec).
  copyFileSync(clip, join(ws, "Portfolio", basename(clip)));
  const studied = rs("study");
  check("Look builder: the reel is studied", studied.reels.length === 1 && existsSync(studied.reels[0].sheet) && ["calm", "medium", "fast"].includes(studied.summary.pace), studied.summary.pace);
  const options = rs("look-options");
  check("Look builder: offers its choices", options.caption_styles.length === 4 && Object.keys(options.type).length >= 8);
  const spec = {
    name: "Field Notes",
    mood: "dry, quick, confident",
    description: "Short white captions on a dark bar and a lime highlight.",
    best_for: ["tips", "explainers"],
    type: { captions: "grotesk", titles: "grotesk-bold", label: "mono", size: "medium" },
    captions: { style: "bar", words: [2, 4], entrance: "typewriter", emphasis: "colour" },
    colours: { surface: "#141414", text: "#F4F4F0", highlight: "#C8FF4D" },
    pace: studied.summary.pace,
    sound: { effects: "crisp", music: "pulse-minimal" },
  };
  const refused = spawnSync(process.execPath, [pluginPath("scripts", "rs.mjs"), "make-look", "--spec", JSON.stringify({ ...spec, end_text: "follow @someone" })], { env, encoding: "utf8" });
  check("Look builder: refuses someone's handle", JSON.parse(refused.stdout).ok === false);
  const built = rs("make-look", "--spec", JSON.stringify(spec));
  check("Look builder: the new look is saved", built.look === "field-notes" && rs("looks").looks.some((l) => l.id === "field-notes"));
  const previews = rs("look-previews", ...P);
  check("Swap look: every look previewed, the new ones too", previews.looks.length === 6 && existsSync(previews.sheet), `${previews.looks.length} looks`);
  rs("look", "field-notes", ...P);
  const p3 = readJson(join(project, "plan.json"));
  p3.look = "field-notes";
  writeFileSync(join(project, "plan.json"), JSON.stringify(p3, null, 2));
  check("Swap look: plan accepted", (rs("plan", ...P).problems || []).length === 0);
  rs("preview", ...P);
  const swapped = make("Swap look");
  check("Swap look: the reel uses the new look", swapped.reel.look === "field-notes");
  check("Swap look: its colours are in the layout", readFileSync(join(project, "comp", "compositions", "captions.html"), "utf8").includes("#C8FF4D"));
  check("Swap look: quick changes start afresh", (readJson(join(project, "project.json")).tweaks || []).length === 0);

  // Less sound.
  rs("tweak", "less-sound", ...P);
  const quieter = make("Less sound");
  check("Less sound: sounds are quieter", quieter.look.sound.sfx_volume < swapped.look.sound.sfx_volume, `${swapped.look.sound.sfx_volume} -> ${quieter.look.sound.sfx_volume}`);

  check("the original in the Inbox is byte-identical at the end", (await sha256File(inbox)) === before);
} catch (e) {
  console.log(`FAIL  ${e.message}`);
  failed++;
}

const total = Math.round(steps.reduce((a, s) => a + s.s, 0));
console.log(`\n${steps.length} commands, ${total}s. ${failed ? `${failed} failed` : "all checks passed"}. Workspace: ${home}`);
writeFileSync(join(home, "flow-steps.json"), JSON.stringify(steps, null, 2));
process.exit(failed ? 1 : 0);
