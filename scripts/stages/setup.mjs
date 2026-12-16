// One-time setup, one step per call so the installer can ask before each:
//   tools      FFmpeg, pinned and checksum-verified, into ~/.reel-studio/runtime (skipped when
//              a working one is already installed; ~80 MB download)
//   engine     the pinned HyperFrames CLI into ~/.reel-studio/engine (npm, ~150 MB)
//   browser    the Chrome it makes videos with (~150 MB, skipped when one is found)
//   speech     the on-device speech-to-text model (~640 MB)
//   telemetry  turn the engine's usage reporting off for good
//   workspace  ~/Reel Studio with Inbox, Projects, Portfolio, Looks, Exports
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { engineDir, hf } from "../lib/hf.mjs";
import { initWorkspace } from "../lib/project.mjs";
import { installFfmpeg, ownFfmpeg } from "../lib/runtime.mjs";
import { ensureDir, loadConfig, run, UserError, writeJson } from "../lib/util.mjs";

export const SETUP_STEPS = ["tools", "engine", "browser", "speech", "telemetry", "workspace"];

/** Is there an FFmpeg and FFprobe that actually start? Returns the version line or null. */
export async function workingFfmpeg() {
  try {
    const a = await run("ffmpeg", ["-hide_banner", "-version"], { check: false });
    const b = await run("ffprobe", ["-hide_banner", "-version"], { check: false });
    if (a.code !== 0 || b.code !== 0) return null;
    return (a.stdout.match(/ffmpeg version (\S+)/) || [null, "unknown"])[1];
  } catch {
    return null;
  }
}

/**
 * npm, started through the Node that runs us, so it works without a system Node and without
 * a shell (on Windows npm is a .cmd file). Falls back to npm on PATH.
 */
export function npmCommand(execPath = process.execPath, platform = process.platform) {
  const base = dirname(execPath);
  const cli = platform === "win32" ? join(base, "node_modules", "npm", "bin", "npm-cli.js") : join(base, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  if (existsSync(cli)) return [execPath, [cli]];
  return platform === "win32" ? ["cmd", ["/c", "npm"]] : ["npm", []];
}

export async function setup(step, { force = false } = {}) {
  const cfg = loadConfig("engine");
  switch (step) {
    case "tools": {
      if (!force) {
        const found = await workingFfmpeg();
        if (found) return { step, ffmpeg: found, installed: false, own: Boolean(ownFfmpeg()) };
      }
      const res = await installFfmpeg();
      return { step, ffmpeg: res.version, installed: true, own: true, dir: res.dir };
    }
    case "engine": {
      const dir = ensureDir(engineDir());
      if (!existsSync(join(dir, "package.json"))) writeJson(join(dir, "package.json"), { name: "reel-studio-engine", private: true });
      const [npm, pre] = npmCommand();
      const res = await run(npm, [...pre, "install", "--prefix", dir, `hyperframes@${cfg.hyperframes}`, "--no-fund", "--no-audit", "--loglevel=error"], { check: false });
      if (res.code !== 0) throw new UserError("I couldn't download the video engine, so check your internet connection and try again.", { code: "engine_install_failed", cause: new Error(res.stderr.slice(-2000)) });
      const v = await hf(["--version"], { check: false });
      return { step, installed: `hyperframes@${(v.stdout.match(/\d+\.\d+\.\d+/) || ["?"])[0]}`, dir };
    }
    case "browser": {
      const res = await hf(["browser", "ensure"], { check: false });
      if (res.code !== 0) throw new UserError("I couldn't set up the browser the studio makes videos with, so try again in a minute.", { code: "browser_failed", cause: new Error(res.stderr.slice(-2000)) });
      const path = await hf(["browser", "path"], { check: false });
      return { step, browser: path.stdout.trim().split("\n").pop() };
    }
    case "speech": {
      const res = await hf(["models", "install", cfg.transcribe.engine], { check: false });
      if (res.code !== 0) throw new UserError("I couldn't download the speech-to-text model, so check your internet connection and try again.", { code: "speech_failed", cause: new Error(res.stderr.slice(-2000)) });
      return { step, model: cfg.transcribe.engine };
    }
    case "telemetry": {
      // Our own calls always run with HYPERFRAMES_NO_TELEMETRY=1; this also covers direct use.
      await hf(["telemetry", "disable"], { check: false });
      const st = await hf(["telemetry", "status", "--json"], { json: true, check: false, env: { HYPERFRAMES_NO_TELEMETRY: "" } });
      return { step, telemetry: st.data?.enabled === false ? "off" : "unknown" };
    }
    case "workspace":
      return { step, workspace: initWorkspace() };
    default:
      throw new UserError("I don't know that setup step.", { code: "unknown_step", hint: SETUP_STEPS.join(", ") });
  }
}
