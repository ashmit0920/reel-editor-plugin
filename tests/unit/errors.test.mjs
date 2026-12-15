// AC: a failed step shows a one-sentence plain-language error and a Try again choice; raw stack
// traces go to the project's logs only.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, before, describe, it } from "node:test";
import { pluginPath } from "../../scripts/lib/util.mjs";
import { tempDir } from "./helpers.mjs";

const exec = promisify(execFile);
const RS = pluginPath("scripts", "rs.mjs");

async function rs(args, env = {}) {
  try {
    const { stdout } = await exec(process.execPath, [RS, ...args], { env: { ...process.env, ...env } });
    return { code: 0, out: JSON.parse(stdout), raw: stdout };
  } catch (e) {
    return { code: e.code, out: JSON.parse(e.stdout), raw: e.stdout };
  }
}

const oneSentence = (s) => typeof s === "string" && !s.includes("\n") && /^[A-Z][^]*[.?]$/.test(s) && (s.match(/[.!?](\s|$)/g) || []).length === 1;

describe("plain errors", () => {
  let tmp;
  let project;
  before(() => {
    tmp = tempDir();
    // A reel that has passed its layout check, and an engine that crashes.
    project = join(tmp.dir, "Projects", "2026-01-01-test");
    mkdirSync(join(project, "comp"), { recursive: true });
    mkdirSync(join(project, "logs"), { recursive: true });
    writeFileSync(join(project, "project.json"), JSON.stringify({ schema: 1, slug: "test", stages: { qa: { done: true } } }));
    writeFileSync(join(project, "comp", "reel.json"), JSON.stringify({ width: 1080, height: 1920, duration: 10, captions: [], titles: [] }));
    writeFileSync(join(tmp.dir, "fake-engine.mjs"), 'console.error("Error: EPIPE boom\\n    at Renderer.capture (renderer.js:42:7)"); process.exit(3);\n');
  });
  after(() => tmp.cleanup());

  it("turns an engine crash into one plain sentence with Try again, and logs the details", async () => {
    const res = await rs(["render", "-p", project], { REEL_STUDIO_HF_BIN: join(tmp.dir, "fake-engine.mjs"), REEL_STUDIO_HOME: tmp.dir });
    assert.notEqual(res.code, 0);
    assert.equal(res.out.ok, false);
    assert.equal(res.out.try_again, true);
    assert.ok(oneSentence(res.out.error), `not one plain sentence: ${res.out.error}`);
    assert.doesNotMatch(res.raw, /EPIPE|boom|\bat \w+\.|renderer\.js|stack/i, "internal detail leaked to the person");
    const log = readFileSync(join(project, "logs", "render.log"), "utf8");
    assert.match(log, /EPIPE boom/);
    assert.match(log, /at /);
  });

  it("answers unknown or incomplete requests in plain words too", async () => {
    for (const args of [["render"], ["ingest"], ["frobnicate"], ["status", "-p", join(tmp.dir, "nowhere")]]) {
      const res = await rs(args, { REEL_STUDIO_HOME: tmp.dir });
      assert.equal(res.out.ok, false, args.join(" "));
      assert.ok(typeof res.out.error === "string" && !res.out.error.includes("\n") && !/at \w+ \(/.test(res.out.error), `${args.join(" ")}: ${res.out.error}`);
      assert.doesNotMatch(res.raw, /node:internal|\.mjs:\d+/);
    }
  });

  it("keeps every error message in the scripts to one plain sentence", () => {
    const files = ["ingest", "normalise", "transcribe", "cuts", "plan", "compose", "preview", "qa", "render", "deliver", "auto", "setup", "doctor"]
      .map((f) => pluginPath("scripts", "stages", `${f}.mjs`))
      .concat(["look", "hf", "project", "media"].map((f) => pluginPath("scripts", "lib", `${f}.mjs`)), [RS])
      .filter((f) => existsSync(f));
    let count = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/new UserError\((["`])((?:(?!\1).)*)\1/g)) {
        const msg = m[2].replace(/\$\{[^}]*\}/g, "x");
        count++;
        assert.ok(oneSentence(msg), `${f}: "${msg}" is not one sentence`);
        assert.doesNotMatch(msg, /\b(render|composition|skill|transcod|proxy|pipeline|lint|json|timeline|crf|ffmpeg|hyperframes|stack|exception|null|undefined)\w*/i, `${f}: jargon in "${msg}"`);
      }
    }
    assert.ok(count > 25, `only found ${count} messages`);
  });
});
