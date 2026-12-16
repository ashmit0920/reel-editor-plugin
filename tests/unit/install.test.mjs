// AC (M4): one-file install with no admin rights. Node and FFmpeg come from pinned, checksum-
// verified downloads into ~/.reel-studio/runtime; a download that does not match is refused;
// the launcher finds our own Node first. Every download here is a stand-in archive made by the
// test itself and served from a file: address, so nothing from the internet is run.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { after, before, describe, it } from "node:test";
import { readEntry, writeZip, zipEntries } from "../../scripts/lib/zip.mjs";
import { pluginPath, readJson, run, runtimePath } from "../../scripts/lib/util.mjs";
import { tempDir } from "./helpers.mjs";

const exec = promisify(execFile);
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const pins = readJson(pluginPath("config", "runtime.json"));
const posix = process.platform !== "win32";

describe("zip", () => {
  let t;
  before(() => (t = tempDir()));
  after(() => t.cleanup());

  it("writes archives it can read back, keeping file modes", () => {
    const big = Buffer.alloc(200_000, "reel ");
    const zip = join(t.dir, "a.zip");
    writeZip(zip, [
      { name: "x/run", data: Buffer.from("#!/bin/sh\necho hi\n"), mode: 0o755 },
      { name: "x/big.txt", data: big },
      { name: "x/clip.mp4", data: Buffer.from("not really a video") },
    ]);
    const z = zipEntries(zip);
    assert.deepEqual(z.entries.map((e) => e.name), ["x/run", "x/big.txt", "x/clip.mp4"]);
    assert.equal(z.entries[0].mode & 0o777, 0o755);
    assert.equal(z.entries[1].method, 8, "text is deflated");
    assert.equal(z.entries[2].method, 0, "media is stored");
    assert.ok(statSync(zip).size < 20_000);
    assert.deepEqual(readEntry(z, z.entries[1]), big);
    assert.equal(String(readEntry(z, z.entries[0])), "#!/bin/sh\necho hi\n");
  });

  it("refuses something that is not a zip", () => {
    const f = join(t.dir, "junk.zip");
    writeFileSync(f, "hello");
    assert.throws(() => zipEntries(f));
  });

  it("reads archives made by the system zip tool", { skip: !posix }, async (ctx) => {
    const has = await run("zip", ["-v"], { check: false }).catch(() => null);
    if (!has || has.code !== 0) return ctx.skip("no zip tool");
    mkdirSync(join(t.dir, "src"), { recursive: true });
    writeFileSync(join(t.dir, "src", "a.txt"), "x".repeat(5000));
    await run("zip", ["-q", "-r", join(t.dir, "sys.zip"), "src"], { cwd: t.dir });
    const z = zipEntries(join(t.dir, "sys.zip"));
    const e = z.entries.find((x) => x.name === "src/a.txt");
    assert.equal(String(readEntry(z, e)), "x".repeat(5000));
  });
});

describe("runtime pins", () => {
  it("pins Node LTS and FFmpeg for every supported computer, with checksums", () => {
    for (const k of ["darwin-arm64", "darwin-x64", "win32-x64", "win32-arm64", "linux-x64", "linux-arm64"]) {
      const b = pins.node.builds[k];
      assert.match(b.sha256, /^[0-9a-f]{64}$/, k);
      assert.ok(b.url.startsWith(`https://nodejs.org/dist/v${pins.node.version}/`), k);
    }
    for (const k of ["darwin-arm64", "darwin-x64", "win32-x64", "linux-x64", "linux-arm64"]) {
      const b = pins.ffmpeg.builds[k];
      assert.ok(b.files.length >= 1, k);
      for (const f of b.files) {
        assert.match(f.sha256, /^[0-9a-f]{64}$/, k);
        assert.ok(f.urls.every((u) => u.startsWith("https://")), k);
        assert.ok(Object.keys(f.take).length >= 1, k);
      }
    }
  });

  it("keeps the bootstrap scripts' pins in step with config/runtime.json", () => {
    const sh = readFileSync(pluginPath("scripts", "bootstrap.sh"), "utf8");
    const ps = readFileSync(pluginPath("scripts", "bootstrap.ps1"), "utf8");
    assert.ok(sh.includes(`NODE_VERSION="${pins.node.version}"`));
    assert.ok(ps.includes(`$NodeVersion = "${pins.node.version}"`));
    for (const k of ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"]) {
      assert.ok(sh.includes(`PIN_${k.replace("-", "_")}="${pins.node.builds[k].sha256}"`), k);
    }
    assert.ok(ps.includes(`"x64"   = "${pins.node.builds["win32-x64"].sha256}"`));
    assert.ok(ps.includes(`"arm64" = "${pins.node.builds["win32-arm64"].sha256}"`));
    // The minimum Node matches what the studio's own readiness check asks for.
    const min = readJson(pluginPath("config", "engine.json")).node_min;
    if (min) assert.ok(sh.includes(`NODE_MIN="${min}"`) && ps.includes(`[version]"${min}"`));
  });

  it("gives Windows on Arm the x64 FFmpeg (Windows 11 runs it)", async () => {
    const { ffmpegBuild } = await import("../../scripts/lib/runtime.mjs");
    assert.equal(ffmpegBuild("win32-arm64", pins), pins.ffmpeg.builds["win32-x64"]);
    assert.equal(ffmpegBuild("sunos-x64", pins), null);
  });
});

describe("FFmpeg install", { skip: !posix }, () => {
  let t;
  let env;
  before(() => {
    t = tempDir();
    env = { REEL_STUDIO_RUNTIME: process.env.REEL_STUDIO_RUNTIME, REEL_STUDIO_RUNTIME_CONFIG: process.env.REEL_STUDIO_RUNTIME_CONFIG };
  });
  after(() => {
    for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
    t.cleanup();
  });

  // Stand-ins shaped like the real downloads: one zip per tool, the tool at the top.
  function standIns(name, { tamper = false, missing = false } = {}) {
    const dir = join(t.dir, name);
    mkdirSync(dir, { recursive: true });
    const files = ["ffmpeg", "ffprobe"].map((tool) => {
      const zip = join(dir, `${tool}.zip`);
      writeZip(zip, [{ name: missing ? "other" : tool, data: Buffer.from(`#!/bin/sh\necho "${tool} version 9.1-standin"\n`), mode: 0o755 }]);
      return { urls: [pathToFileURL(zip).href], sha256: tamper ? "0".repeat(64) : sha(zip), take: { [tool]: tool } };
    });
    const cfg = { node: pins.node, ffmpeg: { ...pins.ffmpeg, builds: { [`${process.platform}-${process.arch}`]: { files } } } };
    const file = join(dir, "runtime.json");
    writeFileSync(file, JSON.stringify(cfg));
    process.env.REEL_STUDIO_RUNTIME_CONFIG = file;
    process.env.REEL_STUDIO_RUNTIME = join(dir, "runtime");
    return join(dir, "runtime");
  }

  it("downloads, checks and unpacks FFmpeg into the runtime folder, ready to start", async () => {
    const root = standIns("good");
    const { installFfmpeg, ownFfmpeg } = await import("../../scripts/lib/runtime.mjs");
    const res = await installFfmpeg();
    assert.equal(res.version, pins.ffmpeg.version);
    const own = ownFfmpeg();
    assert.ok(own, "installed");
    assert.equal(own.version, pins.ffmpeg.version);
    assert.equal(statSync(own.ffmpeg).mode & 0o111, 0o111, "can be started");
    assert.ok(!existsSync(join(root, ".ffmpeg-staging")) && !existsSync(join(root, ".downloads")), "no leftovers");
    // Our own folder comes first on the PATH every tool we start sees.
    const path = runtimePath("/usr/bin");
    assert.equal(path.split(delimiter)[0], join(root, "ffmpeg"));
    const out = await run("ffmpeg", ["-version"], { env: { PATH: path } });
    assert.match(out.stdout, /9\.1-standin/);
  });

  it("refuses a download whose checksum does not match and installs nothing", async () => {
    const root = standIns("tampered", { tamper: true });
    const { installFfmpeg } = await import("../../scripts/lib/runtime.mjs");
    await assert.rejects(installFfmpeg(), (e) => e.code === "checksum_mismatch" && /didn't match/.test(e.message));
    assert.ok(!existsSync(join(root, "ffmpeg")));
    assert.ok(!existsSync(join(root, ".downloads", `ffmpeg-${process.platform}-${process.arch}-0.zip`)), "bad file removed");
  });

  it("stops when a download lacks the expected file", async () => {
    standIns("missing", { missing: true });
    const { installFfmpeg } = await import("../../scripts/lib/runtime.mjs");
    await assert.rejects(installFfmpeg(), (e) => e.code === "archive_missing_file");
  });

  it("says plainly when the internet is out", async () => {
    standIns("offline");
    const cfg = readJson(process.env.REEL_STUDIO_RUNTIME_CONFIG);
    for (const f of Object.values(cfg.ffmpeg.builds)[0].files) f.urls = [pathToFileURL(join(t.dir, "nowhere.zip")).href];
    writeFileSync(process.env.REEL_STUDIO_RUNTIME_CONFIG, JSON.stringify(cfg));
    const { installFfmpeg } = await import("../../scripts/lib/runtime.mjs");
    await assert.rejects(installFfmpeg(), (e) => e.code === "download_failed" && /internet/.test(e.message));
  });

  it("skips the download when FFmpeg already works", async () => {
    const { setup } = await import("../../scripts/stages/setup.mjs");
    const res = await setup("tools");
    assert.equal(res.installed, false);
  });
});

describe("Node bootstrap (macOS and Linux)", { skip: !posix }, () => {
  let t;
  let tarball;
  const BOOT = pluginPath("scripts", "bootstrap.sh");
  before(async () => {
    t = tempDir();
    // A stand-in Node build: the same layout as nodejs.org's, with a tiny script as `node`.
    const name = "node-v24.24.0-standin";
    mkdirSync(join(t.dir, "src", name, "bin"), { recursive: true });
    writeFileSync(join(t.dir, "src", name, "bin", "node"), "#!/bin/sh\necho v24.24.0\n", { mode: 0o755 });
    tarball = join(t.dir, "node.tar.gz");
    await run("tar", ["-czf", tarball, "-C", join(t.dir, "src"), name]);
  });
  after(() => t.cleanup());

  async function boot(rt, extra = {}, args = []) {
    const env = { ...process.env, REEL_STUDIO_RUNTIME: rt, REEL_STUDIO_IGNORE_SYSTEM_NODE: "1", REEL_STUDIO_NODE_URL: pathToFileURL(tarball).href, REEL_STUDIO_NODE_SHA256: sha(tarball), REEL_STUDIO_NODE_DIR: "node-v24.24.0-standin", ...extra };
    try {
      const { stdout } = await exec("sh", [BOOT, ...args], { env });
      return { code: 0, out: JSON.parse(stdout) };
    } catch (e) {
      return { code: e.code, out: JSON.parse(e.stdout) };
    }
  }

  it("installs Node into the runtime folder when there is none, then reuses it", async () => {
    const rt = join(t.dir, "rt1");
    const first = await boot(rt);
    assert.equal(first.code, 0, JSON.stringify(first.out));
    assert.deepEqual(first.out, { ok: true, node: join(rt, "node", "bin", "node"), version: "24.24.0", installed: true });
    assert.ok(!existsSync(join(rt, ".node-staging")));
    const again = await boot(rt);
    assert.equal(again.out.installed, false);
  });

  it("refuses a Node download whose checksum does not match", async () => {
    const rt = join(t.dir, "rt2");
    const res = await boot(rt, { REEL_STUDIO_NODE_SHA256: "f".repeat(64) });
    assert.equal(res.code, 1);
    assert.equal(res.out.code, "checksum_mismatch");
    assert.ok(!existsSync(join(rt, "node")));
  });

  it("with --check, reports a missing Node without downloading", async () => {
    const rt = join(t.dir, "rt3");
    const res = await boot(rt, {}, ["--check"]);
    assert.equal(res.out.code, "no_node");
    assert.ok(!existsSync(join(rt, "node")));
  });

  it("uses a new-enough Node that is already installed", async () => {
    const rt = join(t.dir, "rt4");
    const res = await boot(rt, { REEL_STUDIO_IGNORE_SYSTEM_NODE: "" });
    assert.equal(res.out.ok, true);
    assert.equal(res.out.installed, false);
  });

  it("says plainly when the internet is out", async () => {
    const res = await boot(join(t.dir, "rt5"), { REEL_STUDIO_NODE_URL: pathToFileURL(join(t.dir, "nowhere.tar.gz")).href });
    assert.equal(res.out.code, "download_failed");
    assert.match(res.out.error, /internet/);
  });
});

describe("launcher", { skip: !posix }, () => {
  const LAUNCH = pluginPath("scripts", "rs");
  let t;
  before(() => (t = tempDir()));
  after(() => t.cleanup());

  it("runs the studio with our own Node when it is there", async () => {
    const rt = join(t.dir, "rt");
    mkdirSync(join(rt, "node", "bin"), { recursive: true });
    // Stand in for our own Node with the Node running this test.
    writeFileSync(join(rt, "node", "bin", "node"), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
    const { stdout } = await exec("sh", [LAUNCH, "looks"], { env: { ...process.env, REEL_STUDIO_RUNTIME: rt, REEL_STUDIO_IGNORE_SYSTEM_NODE: "1" } });
    assert.equal(JSON.parse(stdout).ok, true);
  });

  it("says plainly that setup is needed when there is no Node", async () => {
    const res = await exec("sh", [LAUNCH, "looks"], { env: { ...process.env, REEL_STUDIO_RUNTIME: join(t.dir, "none"), REEL_STUDIO_IGNORE_SYSTEM_NODE: "1" } }).catch((e) => e);
    assert.equal(res.code, 3);
    const out = JSON.parse(res.stdout);
    assert.equal(out.code, "no_node");
    assert.doesNotMatch(out.error, /node|render|composition|skill/i);
  });

  it("has a Windows launcher with Windows line endings", () => {
    const cmd = readFileSync(pluginPath("scripts", "rs.cmd"), "utf8");
    assert.ok(cmd.includes("\r\n") && !/[^\r]\n/.test(cmd));
    assert.ok(cmd.includes("rs.mjs"));
  });

  it("starts npm through our own Node, so no system Node is needed", async () => {
    const { npmCommand } = await import("../../scripts/stages/setup.mjs");
    const [cmd, pre] = npmCommand();
    if (cmd === process.execPath) assert.ok(existsSync(pre[0]) && pre[0].endsWith("npm-cli.js"));
    const [wcmd, wpre] = npmCommand("C:\\nowhere\\node.exe", "win32");
    assert.deepEqual([wcmd, wpre], ["cmd", ["/c", "npm"]]);
  });
});
