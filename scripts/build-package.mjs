#!/usr/bin/env node
// Build the one file people download: dist/reel-studio.zip. Everything sits at the top of the
// zip (so Cowork's Upload plugin and a double-click unzip both work), with INSTALL.md first for
// whoever opens it, person or Claude. Checks the limits Cowork puts on uploaded plugins.
//   node scripts/build-package.mjs [--out dist/reel-studio.zip]
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { ensureDir, PLUGIN_ROOT, readJson } from "./lib/util.mjs";
import { writeZip } from "./lib/zip.mjs";

// What goes in. Tests, test clips, reports and their pictures stay out.
export const INCLUDE = [
  "INSTALL.md",
  "README.md",
  "LICENSES.md",
  "NOTICE",
  "package.json",
  ".claude-plugin",
  "skills",
  "scripts",
  "looks",
  "effects",
  "studio",
  "fonts",
  "models",
  "config",
  "samples",
  "docs/user",
];
const SKIP = [/(^|\/)\.DS_Store$/, /(^|\/)node_modules\//, /\.part$/, /(^|\/)\.git\//];
// Files that must be startable after unzipping on macOS and Linux.
const EXECUTABLE = new Set(["scripts/rs", "scripts/bootstrap.sh", "scripts/rs.mjs"]);

// Cowork's limits for uploaded plugins.
export const LIMITS = { bytes: 200 * 1024 * 1024, files: 5000 };

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** The files that go in the package, as zip names (forward slashes), INSTALL.md first. */
export function packageFiles(root = PLUGIN_ROOT) {
  const files = [];
  for (const item of INCLUDE) {
    const full = join(root, item);
    if (!existsSync(full)) throw new Error(`missing from the package: ${item}`);
    for (const f of statSync(full).isDirectory() ? walk(full) : [full]) {
      const name = relative(root, f).split(sep).join("/");
      if (!SKIP.some((re) => re.test(name))) files.push({ name, file: f, mode: EXECUTABLE.has(name) ? 0o755 : 0o644 });
    }
  }
  return files;
}

/** Everything that would stop the package installing; empty when it is fine. */
export function packageProblems(files) {
  const problems = [];
  const bytes = files.reduce((n, f) => n + statSync(f.file).size, 0);
  if (bytes > LIMITS.bytes) problems.push(`too big: ${bytes} bytes`);
  if (files.length >= LIMITS.files) problems.push(`too many files: ${files.length}`);
  if (files.some((f) => f.name.startsWith("bin/"))) problems.push("a top-level bin/ folder stops Cowork loading the plugin");
  const manifests = files.filter((f) => f.name.endsWith(".claude-plugin/plugin.json"));
  if (manifests.length !== 1 || manifests[0].name !== ".claude-plugin/plugin.json") problems.push("needs exactly one .claude-plugin/plugin.json, at the top");
  if (files.some((f) => f.name.startsWith("tests/"))) problems.push("tests are in the package");
  return { problems, bytes, count: files.length };
}

export function buildPackage(out = join(PLUGIN_ROOT, "dist", "reel-studio.zip")) {
  const files = packageFiles();
  const { problems, bytes, count } = packageProblems(files);
  if (problems.length) throw new Error(`package not built: ${problems.join("; ")}`);
  ensureDir(dirname(out));
  writeZip(out, files);
  const version = readJson(join(PLUGIN_ROOT, ".claude-plugin", "plugin.json")).version;
  return { out, version, files: count, bytes, zip_bytes: statSync(out).size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  const res = buildPackage(values.out);
  process.stdout.write(JSON.stringify({ ok: true, ...res }, null, 2) + "\n");
}
