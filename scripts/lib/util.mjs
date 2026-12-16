// Shared helpers: paths, process runner, JSON IO, checksums, plain-language errors.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function pluginPath(...parts) {
  return join(PLUGIN_ROOT, ...parts);
}

/** An error whose message is safe to show the person: one plain sentence, no jargon. */
export class UserError extends Error {
  constructor(message, { hint, cause, code } = {}) {
    super(message);
    this.name = "UserError";
    this.hint = hint;
    this.code = code;
    if (cause) this.cause = cause;
  }
}

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJson(file, fallback) {
  if (!existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing file: ${file}`);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Write JSON atomically so an interrupted step never leaves half a file behind. */
export function writeJson(file, data) {
  ensureDir(dirname(file));
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, file);
}

export function writeText(file, text) {
  ensureDir(dirname(file));
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

export function loadConfig(name) {
  return readJson(pluginPath("config", `${name}.json`));
}

export function sha256File(file) {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("error", rej)
      .on("end", () => res(h.digest("hex")));
  });
}

let logFile = null;
export function setLogFile(file) {
  logFile = file;
  if (file) ensureDir(dirname(file));
}

export function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join(" ")}\n`;
  if (logFile) appendFileSync(logFile, line);
  if (process.env.REEL_STUDIO_VERBOSE) process.stderr.write(line);
}

/** Where the installer puts Node and FFmpeg when the computer has none (no admin rights needed). */
export function runtimeDir() {
  return process.env.REEL_STUDIO_RUNTIME || join(homedir(), ".reel-studio", "runtime");
}

/** The environment's PATH with our own Node and FFmpeg first, so every tool we start finds them. */
export function runtimePath(path = process.env.PATH || process.env.Path || "") {
  const r = runtimeDir();
  const dirs = [join(r, "ffmpeg"), join(r, "node", process.platform === "win32" ? "" : "bin")].filter((d) => existsSync(d));
  return [...dirs, path].filter(Boolean).join(delimiter);
}

// Every process we start, including those spawned directly (face finding, raw audio reads),
// finds our own Node and FFmpeg first. On Windows process.env is case-insensitive.
process.env.PATH = runtimePath();

/**
 * Run a command. Resolves with { code, stdout, stderr }. Rejects only when `check` is true
 * and the command exits non-zero. Output is always logged, never shown to the person.
 */
export function run(cmd, args, { cwd, env, check = true, input, onStderr } = {}) {
  return new Promise((res, rej) => {
    log("$", cmd, args.join(" "));
    const child = spawn(cmd, args, {
      cwd,
      // The engine never reports usage, never checks for updates, never installs its own skills.
      env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_SKIP_SKILLS: "1", ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => {
      stderr += d;
      if (onStderr) onStderr(String(d));
    });
    child.on("error", (err) => rej(err));
    child.on("close", (code) => {
      if (stderr.trim()) log(`stderr(${cmd}):`, stderr.slice(-4000));
      if (code !== 0 && check) {
        const err = new Error(`${cmd} exited with ${code}: ${stderr.slice(-2000) || stdout.slice(-2000)}`);
        err.code = code;
        err.stdout = stdout;
        err.stderr = stderr;
        return rej(err);
      }
      res({ code, stdout, stderr });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

/** Run a command and return stdout as a Buffer (for raw PCM etc.). */
export function runBuffer(cmd, args, { cwd } = {}) {
  return new Promise((res, rej) => {
    log("$", cmd, args.join(" "));
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let stderr = "";
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", rej);
    child.on("close", (code) => {
      if (code !== 0) return rej(new Error(`${cmd} exited with ${code}: ${stderr.slice(-2000)}`));
      res(Buffer.concat(chunks));
    });
  });
}

/** Parse the last JSON object printed on stdout (CLIs sometimes print progress first). */
export function parseLastJson(text) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through
  }
  for (let i = trimmed.lastIndexOf("\n{"); i >= -1; i = trimmed.lastIndexOf("\n{", i - 1)) {
    const chunk = trimmed.slice(i + 1);
    try {
      return JSON.parse(chunk);
    } catch {
      if (i <= 0) break;
    }
  }
  const first = trimmed.indexOf("{");
  if (first >= 0) return JSON.parse(trimmed.slice(first));
  throw new Error("No JSON in output");
}

export const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function slugify(text, max = 40) {
  const s = String(text)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (s.slice(0, max).replace(/-+$/g, "") || "clip");
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function median(values) {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return NaN;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
