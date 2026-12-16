// End-to-end: every clip in tests/clips/ through the whole studio, unattended, in a throwaway
// workspace. A clip passes when the reel is made, every caption and title passed the face and
// safe-zone checks, the video is 1080x1920 at the right length and loudness, subtitles exist, and
// the original in the Inbox is byte-identical afterwards.
//   node tests/e2e/run.mjs [--look <id>] [clip ...]     (default look: linen; the cut follows the look)
import { copyFileSync, existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { measureLoudness, probe } from "../../scripts/lib/media.mjs";
import { pluginPath, readJson, sha256File } from "../../scripts/lib/util.mjs";

const clipsDir = pluginPath("tests", "clips");
const VIDEO = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv"]);
const args = process.argv.slice(2);
const lookAt = args.indexOf("--look");
const look = lookAt >= 0 ? args.splice(lookAt, 2)[1] : "linen";
const clips = args.length
  ? args
  : existsSync(clipsDir) ? readdirSync(clipsDir).filter((f) => VIDEO.has(extname(f).toLowerCase())).map((f) => join(clipsDir, f)) : [];
if (!clips.length) {
  console.log("No test clips. Run tests/clips/fetch.sh first.");
  process.exit(2);
}

process.env.REEL_STUDIO_HOME = mkdtempSync(join(tmpdir(), "rs-e2e-"));
const { initWorkspace } = await import("../../scripts/lib/project.mjs");
const { auto } = await import("../../scripts/stages/auto.mjs");
const root = initWorkspace();
const results = [];

for (const clip of clips) {
  const name = basename(clip);
  const inbox = join(root, "Inbox", name);
  copyFileSync(clip, inbox);
  const before = await sha256File(inbox);
  const checks = {};
  let timings = null;
  let error = null;
  let facts = null;
  try {
    const r = await auto(inbox, { look, name: basename(name, extname(name)).slice(0, 30) });
    timings = { ...r.timings, total: r.total_seconds, clip: (await probe(inbox)).duration, reel: r.duration };
    const reel = readJson(join(r.project, "comp", "reel.json"));
    const qa = readJson(join(r.project, "qa", "report.json"));
    const info = await probe(r.video);
    const loud = await measureLoudness(r.video);
    checks.made = true;
    checks.face_and_safe_zone = qa.passed && qa.results.every((x) => !x.problems.length);
    checks.size = info.width === 1080 && info.height === 1920;
    checks.length = Math.abs(info.duration - reel.duration) < 0.15;
    checks.loudness = Math.abs(Number(loud.input_i) + 14) <= 1 && Number(loud.input_tp) <= -1;
    checks.subtitles = r.files.some((f) => f.endsWith(".srt"));
    checks.caption_words = reel.captions.every((c) => c.words.length <= reel.max_words);
    const tr = readJson(join(r.project, "transcript.json"));
    const src = (await probe(inbox));
    facts = {
      source: { width: src.width, height: src.height, rotation: src.rotation, fps: src.fps, vfr: src.variable_frame_rate, codec: src.video_codec },
      words: tr.words.length,
      words_per_minute: Math.round((tr.words.length / Math.max(1, tr.duration)) * 60),
      look: r.look,
      cut: r.cut,
      reel_s: reel.duration,
      faces_seen: reel.faces.length,
      face_finder: (({ detector, sampled, found, others, dropped }) => ({ detector, sampled, found, others: others?.length ?? 0, dropped }))(readJson(join(r.project, "work", "faces.json"))),
      captions: reel.captions.length,
      captions_hidden: reel.captions.filter((c) => c.hidden).length,
      titles: reel.titles.length,
      qa_rounds: qa.rounds,
      backed: [...reel.captions, ...reel.titles].filter((x) => x.backed).length,
      loudness: { i: Number(loud.input_i), tp: Number(loud.input_tp) },
      project: r.project,
    };
  } catch (e) {
    error = e.message + (e.hint ? ` (${e.hint})` : "");
  }
  checks.original_intact = (await sha256File(inbox)) === before;
  const pass = !error && Object.values(checks).every(Boolean);
  results.push({ clip: name, pass, checks, timings, facts, error });
  writeFileSync(join(root, "e2e-results.json"), JSON.stringify(results, null, 2));
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${error || Object.entries(checks).filter(([, v]) => !v).map(([k]) => k).join(", ") || ""}  ${timings ? `${timings.total}s` : ""}`);
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed} of ${results.length} clips passed in ${look}. Workspace: ${root}`);
console.log(JSON.stringify(results, null, 2));
process.exit(passed === results.length ? 0 : 1);
