// AC: the original clip is byte-identical after the whole process (checksum test), and bad
// inputs are refused in plain words.
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { ingest } from "../../scripts/stages/ingest.mjs";
import { readJson, sha256File, UserError } from "../../scripts/lib/util.mjs";
import { makeClip, tempDir } from "./helpers.mjs";

describe("ingest", () => {
  let tmp;
  let clip;
  before(async () => {
    tmp = tempDir();
    clip = await makeClip(join(tmp.dir, "My first take.mp4"), { seconds: 4 });
  });
  after(() => tmp.cleanup());

  it("copies the clip and leaves the original byte-identical", async () => {
    const root = join(tmp.dir, "ws");
    const sum = await sha256File(clip);
    const mtime = statSync(clip).mtimeMs;
    const res = await ingest(clip, { root });
    assert.equal(await sha256File(clip), sum, "original changed");
    assert.equal(statSync(clip).mtimeMs, mtime, "original touched");
    const meta = readJson(join(res.project, "project.json"));
    assert.equal(meta.original.sha256, sum);
    assert.equal(await sha256File(meta.source.path), sum, "copy differs from original");
    assert.ok(meta.source.path.startsWith(res.project), "copy not inside the project");
    assert.match(readdirSync(join(root, "Projects"))[0], /^\d{4}-\d{2}-\d{2}-my-first-take$/);
  });

  it("makes a new project for the same clip instead of overwriting", async () => {
    const root = join(tmp.dir, "ws2");
    const a = await ingest(clip, { root });
    const b = await ingest(clip, { root });
    assert.notEqual(a.project, b.project);
    assert.ok(existsSync(join(a.project, "project.json")) && existsSync(join(b.project, "project.json")));
  });

  it("refuses non-videos, very short clips and silent clips in plain words", async () => {
    const root = join(tmp.dir, "ws3");
    const txt = join(tmp.dir, "notes.txt");
    writeFileSync(txt, "hello");
    const short = await makeClip(join(tmp.dir, "short.mp4"), { seconds: 2 });
    const silent = await makeClip(join(tmp.dir, "silent.mp4"), { seconds: 4, audio: false });
    for (const [file, code] of [[txt, "not_video"], [short, "too_short"], [silent, "no_audio"], [join(tmp.dir, "gone.mov"), "missing_clip"]]) {
      await assert.rejects(ingest(file, { root }), (e) => e instanceof UserError && e.code === code && /^[A-Z][^\n]*[.?]$/.test(e.message));
    }
  });
});
