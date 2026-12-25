// AC (M5, F13): a real batch of 10 clips in one look with consistent output. Uses 10-second
// excerpts of the test clips, so it takes about 10 minutes. Every video must be 1080x1920, at the
// apps' sound level, in the same look, cut and closing line, with its original untouched.
//   node tests/e2e/batch.mjs [--look sticker]
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measureLoudness, probe } from "../../scripts/lib/media.mjs";
import { pluginPath, readJson, sha256File } from "../../scripts/lib/util.mjs";

const look = process.argv.includes("--look") ? process.argv[process.argv.indexOf("--look") + 1] : "sticker";
const clips = readdirSync(pluginPath("tests", "clips")).filter((f) => /\.(mp4|mov|m4v|webm|mkv)$/i.test(f)).sort();
if (clips.length < 5) {
  console.log("Run tests/clips/fetch.sh first.");
  process.exit(2);
}
const home = mkdtempSync(join(tmpdir(), "rs-batch-"));
mkdirSync(join(home, "Inbox"), { recursive: true });
const sums = new Map();
for (let i = 0; i < 10; i++) {
  const src = pluginPath("tests", "clips", clips[i % clips.length]);
  const out = join(home, "Inbox", `clip-${String(i + 1).padStart(2, "0")}.mp4`);
  const start = Math.max(0, Math.min((await probe(src)).duration - 10, 4 + Math.floor(i / clips.length) * 11));
  spawnSync("ffmpeg", ["-v", "error", "-y", "-ss", String(start), "-i", src, "-t", "10", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", out]);
  sums.set(out, await sha256File(out));
}
const rs = (...a) => JSON.parse(spawnSync(process.execPath, [pluginPath("scripts", "rs.mjs"), "batch", ...a], { env: { ...process.env, REEL_STUDIO_HOME: home }, encoding: "utf8", maxBuffer: 64 << 20 }).stdout);
const t0 = Date.now();
rs("start", "--look", look, "--end-text", "see you Friday");
rs("prepare");
const r = rs("make");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
check("10 of 10 finished", r.counts?.done === 10, JSON.stringify(r.counts));
for (const c of r.clips) {
  if (c.state !== "done") {
    check(c.name, false, `${c.error} [${c.code}]`);
    continue;
  }
  const video = c.files.find((f) => f.endsWith(".mp4"));
  const info = await probe(video);
  const lufs = Number((await measureLoudness(video)).input_i);
  const meta = readJson(join(c.project, "project.json"));
  const plan = readJson(join(c.project, "plan.json"));
  check(c.name, info.width === 1080 && info.height === 1920 && Math.abs(lufs + 14) <= 1 && meta.look === look && meta.cut_mode === r.mode && plan.end_card.text === "see you Friday", `${info.width}x${info.height}, ${lufs.toFixed(1)} LUFS, ${meta.look}, ${meta.cut_mode}${c.adjusted ? `, ${c.adjusted}` : ""}`);
}
check("ten different files", new Set(r.clips.flatMap((c) => c.files || []).filter((f) => f.endsWith(".mp4"))).size === 10);
let same = true;
for (const [f, s] of sums) same &&= (await sha256File(f)) === s;
check("originals untouched", same);
console.log(`${Math.round((Date.now() - t0) / 1000)} s, in ${home}`);
process.exit(failed ? 1 : 0);
