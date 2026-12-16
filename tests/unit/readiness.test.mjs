// AC (M4): the readiness check reports green or the one thing to fix in plain words, makes its
// test video without the internet, sets expectations by machine, and re-tests after an update.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { doctor, machineFile, pluginVersion, speedEstimate, testComposition, TEST_REF } from "../../scripts/stages/doctor.mjs";
import { tempDir } from "./helpers.mjs";

const JARGON = /\b(render|composition|skill|npm|hyperframes@|brew|winget|PATH)\b/i;

describe("readiness check", () => {
  let t;
  let home;
  before(() => {
    t = tempDir();
    home = process.env.REEL_STUDIO_STATE;
    process.env.REEL_STUDIO_STATE = t.dir;
  });
  after(() => {
    home === undefined ? delete process.env.REEL_STUDIO_STATE : (process.env.REEL_STUDIO_STATE = home);
    t.cleanup();
  });

  it("makes its test video with no internet address in it", () => {
    const html = readFileSync(testComposition(t.dir), "utf8");
    assert.doesNotMatch(html, /https?:\/\//);
    assert.match(html, /assets\/vendor\/gsap\.min\.js/);
  });

  it("turns the test-video time into a plain time estimate", () => {
    const ref = speedEstimate(TEST_REF);
    assert.equal(ref.minutes, 4);
    assert.equal(ref.say, "A 60-second clip takes about 4 minutes to make on this computer.");
    const slow = speedEstimate(TEST_REF * 3);
    assert.ok(slow.minutes > ref.minutes * 2.5);
    assert.equal(speedEstimate(1, 30).minutes, 1, "never under a minute");
    assert.ok(speedEstimate(10_000).factor <= 30, "capped");
  });

  it("asks for a fresh test video after an update, and not otherwise", async () => {
    writeFileSync(machineFile(), JSON.stringify({ tested_version: "0.0.1", test_seconds: 40 }));
    const before = await doctor();
    assert.equal(before.retest, true);
    assert.equal(before.speed.minutes, 8);
    writeFileSync(machineFile(), JSON.stringify({ tested_version: pluginVersion(), test_seconds: 40 }));
    assert.equal((await doctor()).retest, false);
  });

  it("gives every check a plain label and a plain fix", async () => {
    const res = await doctor();
    for (const c of res.checks) assert.ok(c.label && !JARGON.test(c.label), c.label);
    // Fixes only appear on failure, so read them all from the source.
    const src = readFileSync(join(import.meta.dirname, "..", "..", "scripts", "stages", "doctor.mjs"), "utf8");
    const fixes = [...src.matchAll(/add\("\w+",[^\n]*?"([^"]+)",\s*"([^"]+)"/g)].map((m) => m[2]);
    assert.ok(fixes.length >= 6, `found ${fixes.length}`);
    for (const f of fixes) {
      assert.doesNotMatch(f, JARGON, f);
      assert.doesNotMatch(f, /[/\\]\w/, `no paths: ${f}`);
    }
  });
});

describe("sample clip", () => {
  let t;
  before(() => (t = tempDir()));
  after(() => t.cleanup());

  it("puts the sample in the Inbox once and never overwrites", async () => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const { statSync } = await import("node:fs");
    const exec = promisify(execFile);
    const env = { ...process.env, REEL_STUDIO_HOME: join(t.dir, "Reel Studio"), REEL_STUDIO_STATE: t.dir };
    const rs = async () => JSON.parse((await exec(process.execPath, [join(import.meta.dirname, "..", "..", "scripts", "rs.mjs"), "sample"], { env })).stdout);
    const first = await rs();
    assert.equal(first.added, true);
    assert.ok(statSync(first.clip).size > 1_000_000);
    writeFileSync(first.clip, "mine now");
    const again = await rs();
    assert.equal(again.added, false);
    assert.equal(readFileSync(first.clip, "utf8"), "mine now");
    const inbox = JSON.parse((await exec(process.execPath, [join(import.meta.dirname, "..", "..", "scripts", "rs.mjs"), "inbox"], { env })).stdout);
    assert.equal(inbox.clips[0].name, "Sample clip.mp4");
  });

  it("is short, small and credited", () => {
    const dir = join(import.meta.dirname, "..", "..", "samples");
    assert.ok(readFileSync(join(dir, "sample-clip.mp4")).length < 6_000_000);
    assert.match(readFileSync(join(dir, "README.md"), "utf8"), /courtesy of NASA/);
  });
});
