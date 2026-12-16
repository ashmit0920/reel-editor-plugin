// Fetching the tools a clean computer lacks, with no admin rights: FFmpeg (here) and Node (in
// scripts/bootstrap.sh / bootstrap.ps1, which run before Node exists). Everything goes into
// ~/.reel-studio/runtime; every download is checked against the SHA-256 pinned in
// config/runtime.json before anything in it is used.
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { zipEntries, readEntry } from "./zip.mjs";
import { ensureDir, log, pluginPath, readJson, run, runtimeDir, sha256File, UserError } from "./util.mjs";

/** The runtime pins; REEL_STUDIO_RUNTIME_CONFIG swaps in another file (tests use local files). */
export function runtimeConfig() {
  return readJson(process.env.REEL_STUDIO_RUNTIME_CONFIG || pluginPath("config", "runtime.json"));
}

/** darwin-arm64, darwin-x64, linux-x64, linux-arm64, win32-x64 or win32-arm64. */
export function platformKey(platform = process.platform, arch = process.arch) {
  return `${platform}-${arch}`;
}

/** The FFmpeg build for this computer. Windows on Arm runs the x64 build (Windows 11 emulates it). */
export function ffmpegBuild(key = platformKey(), cfg = runtimeConfig()) {
  const builds = cfg.ffmpeg.builds;
  return builds[key] || (key === "win32-arm64" ? builds["win32-x64"] : null);
}

/**
 * Download `url` to `dest`. curl comes with macOS and Windows 10/11 and follows the computer's
 * proxy settings; Node's own fetch is the fallback. file: URLs are copied (tests).
 */
export async function download(url, dest) {
  ensureDir(dirname(dest));
  const part = `${dest}.part`;
  rmSync(part, { force: true });
  if (url.startsWith("file:")) {
    writeFileSync(part, readFileSync(fileURLToPath(url)));
  } else {
    let done = false;
    try {
      const res = await run("curl", ["-fsSL", "--retry", "3", "--connect-timeout", "20", "-o", part, url], { check: false });
      done = res.code === 0;
    } catch {
      done = false; // no curl on this computer
    }
    if (!done) {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
      writeFileSync(part, Buffer.from(await res.arrayBuffer()));
    }
  }
  renameSync(part, dest);
  return dest;
}

/** Download one pinned file, trying its mirrors in turn; refuse it if the checksum differs. */
export async function fetchPinned(file, dest) {
  let last = null;
  for (const url of file.urls) {
    try {
      await download(url, dest);
    } catch (e) {
      last = e;
      log("download failed", url, String(e));
      continue;
    }
    const sum = await sha256File(dest);
    if (sum === file.sha256) return dest;
    rmSync(dest, { force: true });
    // A file that does not match is never used, even if another mirror might work: say so.
    throw new UserError("A download didn't match what I expected, so I stopped to keep your computer safe; try again later.", { code: "checksum_mismatch", hint: `${url}: ${sum}` });
  }
  throw new UserError("I couldn't download the video tools, so check your internet connection and try again.", { code: "download_failed", cause: last });
}

/** Our own FFmpeg, if installed: { dir, ffmpeg, ffprobe, version }. */
export function ownFfmpeg() {
  const dir = join(runtimeDir(), "ffmpeg");
  const exe = process.platform === "win32" ? ".exe" : "";
  const ffmpeg = join(dir, `ffmpeg${exe}`);
  const ffprobe = join(dir, `ffprobe${exe}`);
  if (!existsSync(ffmpeg) || !existsSync(ffprobe)) return null;
  const stamp = readJson(join(dir, "installed.json"), {});
  return { dir, ffmpeg, ffprobe, version: stamp.version ?? null };
}

/**
 * Install FFmpeg and FFprobe into the runtime folder. Files go to a staging folder first and
 * move into place only when every one is checked and unpacked.
 */
export async function installFfmpeg({ key = platformKey() } = {}) {
  const cfg = runtimeConfig();
  const build = ffmpegBuild(key, cfg);
  if (!build) throw new UserError("I can't set up the video tools on this kind of computer yet; the setup guide shows how to add them yourself.", { code: "unsupported_platform", hint: key });
  const root = ensureDir(runtimeDir());
  const stage = join(root, ".ffmpeg-staging");
  const downloads = join(root, ".downloads");
  rmSync(stage, { recursive: true, force: true });
  ensureDir(stage);
  for (const [i, file] of build.files.entries()) {
    const archive = await fetchPinned(file, join(downloads, `ffmpeg-${key}-${i}.zip`));
    let zip;
    try {
      zip = zipEntries(archive);
    } catch (e) {
      throw new UserError("A download came through damaged, so try again.", { code: "bad_archive", cause: e });
    }
    for (const [out, inside] of Object.entries(file.take)) {
      const entry = zip.entries.find((x) => x.name === inside);
      if (!entry) throw new UserError("A download didn't contain what I expected, so I stopped; try again later.", { code: "archive_missing_file", hint: `${inside} in ${file.urls[0]}` });
      const target = join(stage, out);
      writeFileSync(target, readEntry(zip, entry));
      if (!out.endsWith(".txt")) chmodSync(target, 0o755);
    }
    rmSync(archive, { force: true });
  }
  writeFileSync(join(stage, "installed.json"), JSON.stringify({ version: cfg.ffmpeg.version, key, source: cfg.ffmpeg.source, license: cfg.ffmpeg.license }, null, 2));
  const dir = join(root, "ffmpeg");
  rmSync(dir, { recursive: true, force: true });
  renameSync(stage, dir);
  rmSync(downloads, { recursive: true, force: true });
  return { dir, version: cfg.ffmpeg.version, key };
}
