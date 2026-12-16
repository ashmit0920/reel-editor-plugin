// Locate and run the pinned HyperFrames CLI. Telemetry is always off for our calls.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ensureDir, loadConfig, parseLastJson, pluginPath, run, UserError } from "./util.mjs";

/** Reel Studio's own cache (sounds, the engine's extracted frames); safe to delete. */
export function cacheDir(sub) {
  const root = process.env.REEL_STUDIO_CACHE || join(homedir(), ".reel-studio", "cache");
  return ensureDir(sub ? join(root, sub) : root);
}

export function engineDir() {
  return process.env.REEL_STUDIO_ENGINE_DIR || join(homedir(), ".reel-studio", "engine");
}

/** Returns [command, prefixArgs] for invoking the HyperFrames CLI. */
export function resolveHyperframes() {
  const pin = loadConfig("engine").hyperframes;
  const candidates = [
    process.env.REEL_STUDIO_HF_BIN,
    join(engineDir(), "node_modules", "hyperframes", "bin", "hyperframes.mjs"),
    pluginPath("node_modules", "hyperframes", "bin", "hyperframes.mjs"),
  ].filter(Boolean);
  for (const bin of candidates) {
    if (existsSync(bin)) return { cmd: process.execPath, prefix: [bin], source: bin, pin };
  }
  return { cmd: "npx", prefix: ["--yes", `hyperframes@${pin}`], source: `npx hyperframes@${pin}`, pin };
}

/**
 * Run `hyperframes <args>`. With json: true, parses the JSON result. Long commands (render,
 * transcribe) pass onStderr to observe progress.
 */
export async function hf(args, { cwd, json = false, check = true, onStderr, env } = {}) {
  const { cmd, prefix } = resolveHyperframes();
  // Frames the engine pulls out of the footage go in our cache, which delivery empties.
  const res = await run(cmd, [...prefix, ...args], { cwd, check: false, onStderr, env: { HYPERFRAMES_EXTRACT_CACHE_DIR: cacheDir("frames"), ...env } });
  if (res.code !== 0 && check) {
    const err = new Error(`hyperframes ${args[0]} failed (${res.code}): ${(res.stderr || res.stdout).slice(-3000)}`);
    err.stdout = res.stdout;
    err.stderr = res.stderr;
    throw err;
  }
  if (!json) return res;
  try {
    return { ...res, data: parseLastJson(res.stdout) };
  } catch (e) {
    if (!check) return { ...res, data: null };
    throw new UserError("The video engine gave an answer I couldn't read, so try again.", { cause: e, code: "engine_unreadable" });
  }
}
