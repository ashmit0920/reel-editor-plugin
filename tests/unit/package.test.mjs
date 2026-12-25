// AC (M4): one-file install. The download is one zip that Cowork's Upload plugin accepts and a
// double-click unzips, with INSTALL.md first and the launchers still startable.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { buildPackage, packageFiles, packageProblems } from "../../scripts/build-package.mjs";
import { zipEntries } from "../../scripts/lib/zip.mjs";
import { tempDir } from "./helpers.mjs";

describe("one-file package", () => {
  let t;
  let res;
  let zip;
  before(() => {
    t = tempDir();
    res = buildPackage(join(t.dir, "reel-studio.zip"));
    zip = zipEntries(res.out);
  });
  after(() => t.cleanup());

  it("fits Cowork's upload limits", () => {
    assert.ok(res.files < 5000 && res.bytes < 200 * 1024 * 1024);
    assert.ok(res.zip_bytes < 20 * 1024 * 1024, "small enough to download quickly");
  });

  it("opens with INSTALL.md and has one plugin manifest at the top", () => {
    assert.equal(zip.entries[0].name, "INSTALL.md");
    assert.deepEqual(zip.entries.filter((e) => e.name.endsWith("plugin.json")).map((e) => e.name), [".claude-plugin/plugin.json"]);
    for (const need of ["skills/install/SKILL.md", "skills/reel-studio/SKILL.md", "skills/batch/SKILL.md", "skills/footage-sorter/SKILL.md", "skills/help/SKILL.md", "effects/board.html", "effects/manifest.json", "effects/lower-third/effect.html", "effects/lower-third/preview.mp4", "studio/index.html", "studio/tokens.css", "docs/user/features.md", "scripts/rs", "scripts/rs.cmd", "scripts/bootstrap.sh", "scripts/bootstrap.ps1", "config/runtime.json", "samples/sample-clip.mp4", "docs/user/install-windows.md", "docs/user/troubleshooting.md", "LICENSES.md", "NOTICE"]) {
      assert.ok(zip.entries.some((e) => e.name === need), need);
    }
  });

  it("leaves out tests, test clips, reports and top-level bin/", () => {
    assert.ok(!zip.entries.some((e) => /^(tests|bin|dist|node_modules)\/|^docs\/(?!user\/)/.test(e.name)));
  });

  it("keeps the launchers startable after unzipping", () => {
    for (const n of ["scripts/rs", "scripts/bootstrap.sh"]) assert.equal(zip.entries.find((e) => e.name === n).mode & 0o777, 0o755, n);
  });

  it("flags what would stop an install", () => {
    const files = packageFiles();
    assert.deepEqual(packageProblems(files).problems, []);
    const fake = [...files, { name: "bin/tool", file: files[0].file }, { name: "x/.claude-plugin/plugin.json", file: files[0].file }];
    const { problems } = packageProblems(fake);
    assert.ok(problems.some((p) => p.includes("bin/")));
    assert.ok(problems.some((p) => p.includes("exactly one")));
  });

  it("carries no personal details or paths from the machine it was built on", () => {
    for (const f of packageFiles()) {
      if (/\.(mp4|woff2|onnx|png|jpg)$/.test(f.name)) continue;
      const text = readFileSync(f.file, "utf8");
      // Licence texts keep their authors' own addresses.
      if (!/(LICENSE|OFL)[^/]*$/.test(f.name)) assert.doesNotMatch(text, /@(gmail|outlook|yahoo|icloud)\.com/i, f.name);
      assert.doesNotMatch(text, /\/root\/|\/home\/user\//, f.name);
    }
  });
});
