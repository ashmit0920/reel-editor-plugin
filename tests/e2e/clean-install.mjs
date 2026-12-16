#!/usr/bin/env node
// Clean-install walk: the install flow from INSTALL.md on a pretend clean computer.
//   node tests/e2e/clean-install.mjs [--out <report.json>]
// A fresh home folder, and a PATH holding only basic system tools: no Node, no FFmpeg. The
// downloads are stand-ins made here (served from file: addresses) that hand over to this
// machine's own Node and FFmpeg, because programs downloaded from the internet are not run in
// this test environment. The video engine and its browser and model are shared with this
// machine (REEL_STUDIO_ENGINE_DIR, the download cache and the browser settings) to save 1 GB of
// downloads.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildPackage } from "../../scripts/build-package.mjs";
import { pluginPath, readJson } from "../../scripts/lib/util.mjs";
import { writeZip } from "../../scripts/lib/zip.mjs";

const { values } = parseArgs({ options: { out: { type: "string" }, keep: { type: "boolean" } } });
const T = mkdtempSync(join(tmpdir(), "rs-clean-"));
const HOME = join(T, "home");
const PKG = join(HOME, ".reel-studio", "plugin");
const results = [];
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const which = (c) => spawnSync("sh", ["-c", `command -v ${c}`], { encoding: "utf8" }).stdout.trim();

function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  process.stderr.write(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}\n`);
}

// A PATH with only basic tools, as on a Mac or Linux computer fresh out of the box.
const BIN = join(T, "bin");
mkdirSync(BIN, { recursive: true });
for (const tool of ["sh", "bash", "tar", "gzip", "curl", "unzip", "cat", "cut", "sed", "mkdir", "rm", "mv", "cp", "uname", "sha256sum", "dirname", "ls", "env", "grep", "head", "tail", "chmod", "xdg-open", "awk", "sort", "tr", "wc"]) {
  const p = which(tool);
  if (p) symlinkSync(p, join(BIN, tool));
}
const baseEnv = {
  HOME,
  USERPROFILE: HOME,
  PATH: BIN,
  LANG: "C.UTF-8",
  REEL_STUDIO_ENGINE_DIR: process.env.REEL_STUDIO_ENGINE_DIR || join(homedir(), ".reel-studio", "engine"),
  HTTPS_PROXY: process.env.HTTPS_PROXY || "",
  NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS || "",
  // This machine's browser, standing in for the one `setup browser` downloads on a real computer.
  ...Object.fromEntries(["PUPPETEER_EXECUTABLE_PATH", "CHROME_PATH", "CHROME_BIN", "PLAYWRIGHT_BROWSERS_PATH"].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
};
mkdirSync(HOME, { recursive: true });
// Share the engine's browser and model downloads with this machine.
if (existsSync(join(homedir(), ".cache"))) symlinkSync(join(homedir(), ".cache"), join(HOME, ".cache"));

const sh = (args, env = {}) => {
  const r = spawnSync(join(BIN, "sh"), args, { env: { ...baseEnv, ...env }, encoding: "utf8", maxBuffer: 64 << 20 });
  let out = null;
  for (const text of [r.stdout, r.stdout.trim().split("\n").pop()]) {
    try {
      out = JSON.parse(text);
      break;
    } catch {
      out = null;
    }
  }
  return { code: r.status, out, raw: r.stdout + r.stderr };
};
const rs = (args, env) => sh([join(PKG, "scripts", "rs"), ...args], env);

try {
  // 1. The download.
  const pkg = buildPackage(join(T, "dist", "reel-studio.zip"));
  mkdirSync(join(HOME, "Downloads"), { recursive: true });
  copyFileSync(pkg.out, join(HOME, "Downloads", "reel-studio.zip"));
  check("package builds within Cowork's limits", pkg.files < 5000 && pkg.bytes < 200 * 1024 * 1024, `${pkg.files} files, ${(pkg.zip_bytes / 1e6).toFixed(1)} MB`);

  // 2. Put it somewhere safe (INSTALL.md step 2, Linux line).
  mkdirSync(PKG, { recursive: true });
  const unz = spawnSync(join(BIN, "unzip"), ["-q", "-o", join(HOME, "Downloads", "reel-studio.zip"), "-d", PKG], { env: baseEnv });
  check("unzips with the system unzip tool", unz.status === 0 && existsSync(join(PKG, ".claude-plugin", "plugin.json")));

  // 3. Nothing to run it with yet.
  const pre = rs(["doctor"]);
  check("before setup, the launcher asks for setup in plain words", pre.code === 3 && pre.out?.code === "no_node", pre.out?.error);
  const chk = sh([join(PKG, "scripts", "bootstrap.sh"), "--check"]);
  check("bootstrap --check reports no Node and downloads nothing", chk.out?.code === "no_node" && !existsSync(join(HOME, ".reel-studio", "runtime", "node")));

  // 4. The helper program, from a stand-in download (a Node build that hands over to ours).
  const name = "node-v24.24.0-standin";
  mkdirSync(join(T, "standin", name, "bin"), { recursive: true });
  writeFileSync(join(T, "standin", name, "bin", "node"), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
  const tarball = join(T, "standin", "node.tar.gz");
  spawnSync("tar", ["-czf", tarball, "-C", join(T, "standin"), name]);
  const nodeEnv = { REEL_STUDIO_NODE_URL: pathToFileURL(tarball).href, REEL_STUDIO_NODE_DIR: name };
  const bad = sh([join(PKG, "scripts", "bootstrap.sh")], { ...nodeEnv, REEL_STUDIO_NODE_SHA256: "0".repeat(64) });
  check("a tampered Node download is refused", bad.out?.code === "checksum_mismatch" && !existsSync(join(HOME, ".reel-studio", "runtime", "node")), bad.out?.error);
  const boot = sh([join(PKG, "scripts", "bootstrap.sh")], { ...nodeEnv, REEL_STUDIO_NODE_SHA256: sha(tarball) });
  check("the helper program installs into the hidden folder", boot.out?.ok && boot.out.installed && boot.out.node === join(HOME, ".reel-studio", "runtime", "node", "bin", "node"), JSON.stringify(boot.out));

  // 5. The readiness check now runs, and says the video tools are missing.
  const d1 = rs(["doctor"]);
  const ff = d1.out?.checks?.find((c) => c.id === "ffmpeg");
  check("the readiness check runs through our own Node", d1.out?.ok === true, d1.out?.error);
  check("it says the video tools are missing, with a plain fix", ff && !ff.ok && /setup again/.test(ff.fix), ff?.fix);

  // 6. The video tools, from stand-in downloads shaped like the real ones.
  const realFf = { ffmpeg: which("ffmpeg"), ffprobe: which("ffprobe") };
  const files = Object.entries(realFf).map(([tool, real]) => {
    const zip = join(T, "standin", `${tool}.zip`);
    writeZip(zip, [{ name: tool, data: Buffer.from(`#!/bin/sh\nexec "${real}" "$@"\n`), mode: 0o755 }]);
    return { urls: [pathToFileURL(zip).href], sha256: sha(zip), take: { [tool]: tool } };
  });
  const pins = readJson(pluginPath("config", "runtime.json"));
  const cfgFile = join(T, "standin", "runtime.json");
  const writeCfg = (fs) => writeFileSync(cfgFile, JSON.stringify({ ...pins, ffmpeg: { ...pins.ffmpeg, builds: { [`${process.platform}-${process.arch}`]: { files: fs } } } }));
  writeCfg(files.map((f, i) => (i === 0 ? { ...f, sha256: "f".repeat(64) } : f)));
  const tBad = rs(["setup", "tools"], { REEL_STUDIO_RUNTIME_CONFIG: cfgFile });
  check("a tampered video-tools download is refused, nothing installed", tBad.out?.code === "checksum_mismatch" && !existsSync(join(HOME, ".reel-studio", "runtime", "ffmpeg")), tBad.out?.error);
  writeCfg(files);
  const tools = rs(["setup", "tools"], { REEL_STUDIO_RUNTIME_CONFIG: cfgFile });
  check("the video tools install", tools.out?.ok && tools.out.installed === true, JSON.stringify(tools.out));
  const tools2 = rs(["setup", "tools"], { REEL_STUDIO_RUNTIME_CONFIG: cfgFile });
  check("running it again skips the download", tools2.out?.ok && tools2.out.installed === false);

  // 7. The rest of setup (engine, browser and model are shared with this machine).
  const ws = rs(["setup", "workspace"]);
  check("the Reel Studio folder is made", ws.out?.ok && ["Inbox", "Projects", "Portfolio", "Looks", "Exports"].every((f) => existsSync(join(HOME, "Reel Studio", f))));
  const br = rs(["setup", "browser"]);
  check("the browser it makes videos with is ready", br.out?.ok, br.out?.browser || br.out?.error);
  const tel = rs(["setup", "telemetry"]);
  check("the engine's usage reporting is turned off", tel.out?.ok, tel.out?.telemetry);

  // 8. Proof: readiness check with the 10-second test video and a speed estimate.
  const d2 = rs(["doctor", "--test-render"]);
  const failing = (d2.out?.checks || []).filter((c) => !c.ok && !c.optional).map((c) => c.id);
  check("readiness check is green after setup", d2.out?.ready === true, failing.join(", ") || "all green");
  check("the test video comes out", d2.out?.test_render?.ok === true, `${d2.out?.test_render?.seconds}s`);
  const d3 = rs(["doctor"]);
  check("it sets expectations for this computer", /^A 60-second clip takes about \d+ minutes? to make on this computer\.$/.test(d3.out?.speed?.say || ""), d3.out?.speed?.say);
  check("no re-test needed until the next update", d3.out?.retest === false);

  // 9. The sample clip.
  const s = rs(["sample"]);
  const inbox = rs(["inbox"]);
  check("the sample clip lands in the Inbox", s.out?.added && inbox.out?.clips?.some((c) => c.name === "Sample clip.mp4" && c.new));

  // 10. Adding it to Claude (INSTALL.md step 4) with the real claude program.
  const claude = which("claude");
  if (claude) {
    const cenv = { ...baseEnv, PATH: `${BIN}:${join(HOME, ".reel-studio", "runtime", "node", "bin")}` };
    const v = spawnSync(claude, ["plugin", "validate", PKG], { env: cenv, encoding: "utf8" });
    check("Claude validates the unzipped package", v.status === 0, (v.stdout + v.stderr).trim().split("\n").pop());
    const m = spawnSync(claude, ["plugin", "marketplace", "add", PKG], { env: cenv, encoding: "utf8" });
    const i = spawnSync(claude, ["plugin", "install", "reel-studio@reel-studio"], { env: cenv, encoding: "utf8" });
    const l = spawnSync(claude, ["plugin", "list"], { env: cenv, encoding: "utf8" });
    check("Claude adds and installs it from the folder", m.status === 0 && i.status === 0 && /reel-studio/.test(l.stdout), (m.stdout + m.stderr + i.stdout + i.stderr).trim().replace(/\s+/g, " ").slice(0, 200));
  } else {
    check("Claude adds and installs it from the folder", true, "skipped: no claude program here");
  }
} finally {
  const passed = results.filter((r) => r.ok).length;
  const report = { passed, total: results.length, results };
  if (values.out) writeFileSync(values.out, JSON.stringify(report, null, 2));
  process.stderr.write(`\n${passed} of ${results.length} checks pass\n`);
  if (!values.keep) rmSync(T, { recursive: true, force: true });
  else process.stderr.write(`kept ${T}\n`);
  process.exitCode = passed === results.length ? 0 : 1;
}
