// Readiness check: is everything Reel Studio needs on this computer, and does a short test
// video come out? Every check carries a plain label and, when it fails, a plain fix.
import { existsSync, mkdtempSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineDetector, YUNET_MODEL } from "../lib/faces.mjs";
import { engineDir, hf, resolveHyperframes } from "../lib/hf.mjs";
import { probe } from "../lib/media.mjs";
import { WORKSPACE_FOLDERS, workspaceRoot } from "../lib/project.mjs";
import { loadConfig, run } from "../lib/util.mjs";

const GB = 1024 ** 3;

function newer(version, min) {
  const a = version.replace(/^v/, "").split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

async function tool(cmd) {
  try {
    const res = await run(cmd, ["-version"], { check: false });
    return res.code === 0 ? (res.stdout.split("\n")[0] || "").trim() : null;
  } catch {
    return null;
  }
}

function freeBytes(dir) {
  let d = dir;
  while (d && !existsSync(d)) d = join(d, "..");
  try {
    const s = statfsSync(d || "/");
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

/** A 10-second, 1080x1920 test piece: moving text and a tone, no network needed but fonts. */
export function testComposition(dir, seconds = 10) {
  const html = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  html, body { margin: 0; width: 1080px; height: 1920px; background: #1d1a17; overflow: hidden; }
  #card { position: absolute; left: 140px; top: 820px; width: 800px; text-align: center; color: #fffbf4; font: 500 72px 'Inter', sans-serif; }
</style></head>
<body>
  <div id="root" data-composition-id="doctor" data-start="0" data-duration="${seconds}" data-width="1080" data-height="1920">
    <div id="card" class="clip" data-start="0" data-duration="${seconds}" data-track-index="0"><span id="word">ready</span></div>
  </div>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
  <script>
    window.__timelines = window.__timelines || {};
    const tl = gsap.timeline({ paused: true });
    tl.fromTo("#word", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 0.2);
    tl.fromTo("#word", { scale: 1 }, { scale: 1.2, duration: ${seconds - 1.5}, ease: "none" }, 0.8);
    window.__timelines["doctor"] = tl;
  </script>
</body></html>
`;
  writeFileSync(join(dir, "index.html"), html);
  return join(dir, "index.html");
}

export async function doctor({ render = false } = {}) {
  const cfg = loadConfig("engine");
  const checks = [];
  const add = (id, ok, label, fix, detail, { optional = false } = {}) => checks.push({ id, ok, label, ...(ok ? {} : { fix }), detail, optional });

  const nodeOk = newer(process.versions.node, cfg.node_min);
  add("node", nodeOk, "Node.js is recent enough", `Install Node.js ${cfg.node_min} or newer.`, process.versions.node);

  const ffmpeg = await tool("ffmpeg");
  const ffprobe = await tool("ffprobe");
  add("ffmpeg", Boolean(ffmpeg && ffprobe), "The video tools (FFmpeg) are installed", "Install FFmpeg.", ffmpeg || "not found");

  const engine = resolveHyperframes();
  let version = null;
  try {
    const res = await hf(["--version"], { check: false });
    version = (res.stdout.match(/\d+\.\d+\.\d+/) || [])[0] || null;
  } catch {
    version = null;
  }
  const localEngine = engine.cmd !== "npx";
  add("engine", version === cfg.hyperframes && localEngine, "The video engine is installed", `Install the video engine (hyperframes@${cfg.hyperframes}) into ${engineDir()}.`, `${version || "missing"} via ${engine.source}`);

  if (version) {
    const dr = await hf(["doctor", "--json"], { json: true, check: false });
    const failed = (dr.data?.checks || []).filter((c) => !c.ok && !c.optional).map((c) => c.name);
    add("engine_ready", Boolean(dr.data?.renderReady), "The video engine can make videos", "Let the engine install its browser: run the installer again.", failed.length ? `failing: ${failed.join(", ")}` : "ready");

    const models = await hf(["models", "list", "--json"], { json: true, check: false });
    const speech = (models.data?.models || []).find((m) => m.engine === cfg.transcribe.engine);
    add("speech_model", Boolean(speech?.installed), "The speech-to-text model is downloaded", "Download it now (about 640 MB), or let the first reel do it.", speech?.path || "unknown", { optional: true });

    // Faces are found with the bundled model on the engine's own OpenCV; without it, the
    // engine's older finder is used, which is less sure on busy backgrounds.
    let finder = null;
    try {
      finder = existsSync(YUNET_MODEL) ? await engineDetector() : null;
    } catch {
      finder = null;
    }
    add("face_finder", Boolean(finder?.loadOpenCv), "The face finder is ready", "Run the installer again; until then a simpler face finder is used.", finder?.loadOpenCv ? "YuNet" : "fallback", { optional: true });

    const tel = await hf(["telemetry", "status", "--json"], { json: true, check: false });
    const enabled = tel.data?.enabled ?? tel.data?.telemetry?.enabled;
    add("telemetry", enabled === false, "The engine's usage reporting is off", "Turn it off with the engine's telemetry setting (the installer does this).", enabled === undefined ? "unknown (off for every call Reel Studio makes)" : `${enabled ? "on" : "off"}${tel.data?.source ? ` (${tel.data.source})` : ""}`, { optional: true });
  }

  const root = workspaceRoot();
  const missing = WORKSPACE_FOLDERS.filter((f) => !existsSync(join(root, f)));
  add("workspace", missing.length === 0, "Your Reel Studio folder is set up", "Create the Reel Studio folder (the installer does this).", missing.length ? `missing: ${missing.join(", ")}` : root);

  const free = freeBytes(root);
  add("disk", free === null || free > 2 * GB, "There's enough free space (2 GB)", "Free up some disk space.", free === null ? "unknown" : `${(free / GB).toFixed(1)} GB free`);

  let test = null;
  if (render && checks.filter((c) => !c.optional).every((c) => c.ok || c.id === "workspace")) {
    const dir = mkdtempSync(join(tmpdir(), "reel-studio-doctor-"));
    try {
      testComposition(dir);
      const out = join(dir, "test.mp4");
      const started = Date.now();
      const res = await hf(["render", "--quality", "draft", "-o", out, "--workers", "1", "--quiet"], { cwd: dir, check: false });
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      const info = existsSync(out) ? await probe(out) : null;
      const ok = Boolean(info && info.width === 1080 && info.height === 1920 && Math.abs(info.duration - 10) < 0.2);
      test = { ok, seconds, ...(ok ? {} : { detail: (res.stderr || "").slice(-400) }) };
      add("test_video", ok, "A 10-second test video came out", "Run the installer again; if it still fails, the log has the details.", ok ? `made in ${seconds}s` : "failed");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const ready = checks.filter((c) => !c.optional).every((c) => c.ok);
  return { ready, checks, ...(test ? { test_render: test } : {}) };
}
