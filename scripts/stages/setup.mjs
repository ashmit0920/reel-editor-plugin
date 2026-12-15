// One-time setup, one step per call so the installer can ask before each:
//   engine     the pinned HyperFrames CLI into ~/.reel-studio/engine (npm, ~150 MB)
//   browser    the Chrome it makes videos with (~150 MB, skipped when one is found)
//   speech     the on-device speech-to-text model (~640 MB)
//   telemetry  turn the engine's usage reporting off for good
//   workspace  ~/Reel Studio with Inbox, Projects, Portfolio, Looks, Exports
import { existsSync } from "node:fs";
import { join } from "node:path";
import { engineDir, hf } from "../lib/hf.mjs";
import { initWorkspace } from "../lib/project.mjs";
import { ensureDir, loadConfig, run, UserError, writeJson } from "../lib/util.mjs";

export const SETUP_STEPS = ["engine", "browser", "speech", "telemetry", "workspace"];

export async function setup(step) {
  const cfg = loadConfig("engine");
  switch (step) {
    case "engine": {
      const dir = ensureDir(engineDir());
      if (!existsSync(join(dir, "package.json"))) writeJson(join(dir, "package.json"), { name: "reel-studio-engine", private: true });
      // On Windows npm is a .cmd file, which Node only starts through the shell.
      const [npm, pre] = process.platform === "win32" ? ["cmd", ["/c", "npm"]] : ["npm", []];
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
