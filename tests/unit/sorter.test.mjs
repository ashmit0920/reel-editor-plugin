// AC (M5, F15): shows the plan as a table and moves nothing until approved; writes an undo log;
// renames descriptively; the person's own folder names work; nothing is ever replaced.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { buildSortPlan, checkFolder, guess, safeFolder, sortApply, sortPlan, sortUndo, soundOf } from "../../scripts/stages/sorter.mjs";
import { tempDir } from "./helpers.mjs";

describe("footage sorter", () => {
  const old = process.env.REEL_STUDIO_HOME;
  let dir;
  let id;
  let scan;
  beforeEach(() => {
    process.env.REEL_STUDIO_HOME = join(tempDir().dir, "Reel Studio");
    dir = join(tempDir().dir, "footage");
    mkdirSync(dir, { recursive: true });
    const names = ["IMG_1.mov", "IMG_2.mov", "song.mp3", "pic.jpg"];
    const cats = ["talking-head", "talking-head", "music", "photos"];
    for (const n of names) writeFileSync(join(dir, n), `content of ${n}`);
    writeFileSync(join(dir, "IMG_1.AAE"), "edits");
    id = "2026-12-14-footage";
    const notes = join(process.env.REEL_STUDIO_HOME, "Projects", "_sorts", id);
    mkdirSync(notes, { recursive: true });
    scan = { id, folder: dir, own_folders: [], left_alone: ["notes.txt"], files: names.map((name, i) => {
      const s = statSync(join(dir, name));
      return { n: i + 1, name, path: join(dir, name), ext: name.slice(name.lastIndexOf(".")), date: "2026-12-14", size: s.size, mtime: s.mtimeMs, category: cats[i] };
    }) };
    writeFileSync(join(notes, "scan.json"), JSON.stringify(scan));
  });
  after(() => {
    if (old === undefined) delete process.env.REEL_STUDIO_HOME;
    else process.env.REEL_STUDIO_HOME = old;
  });
  const choices = [{ n: 1, category: "talking-head", name: "cafe window" }, { n: 2, category: "talking-head", name: "Café window" }, { n: 4, skip: true }];
  const tree = () => readdirSync(dir, { recursive: true }).map(String).sort();

  it("names files the way the brief shows, numbering the ones that match", () => {
    const { moves } = buildSortPlan(scan, choices);
    assert.equal(basename(moves[0].to), "2026-12-14_cafe-window-talking-head_01.mov");
    assert.equal(basename(moves[1].to), "2026-12-14_cafe-window-talking-head_02.mov");
    assert.equal(moves[2].folder, "Music");
  });

  it("shows a table and moves nothing until that exact table is approved", () => {
    const before = tree();
    const p = sortPlan(id, choices);
    assert.match(p.table, /\| IMG_1\.mov \| 2026-12-14_cafe-window-talking-head_01\.mov \| Talking head \|/);
    assert.match(p.table, /Staying where they are: pic\.jpg/);
    assert.throws(() => sortApply(id, {}), { code: "not_approved" });
    const changed = sortPlan(id, [{ n: 1, name: "garden" }]);
    assert.throws(() => sortApply(id, { confirm: p.confirm }), { code: "not_approved" }, "an older table's OK doesn't count");
    assert.notEqual(changed.confirm, p.confirm);
    assert.deepEqual(tree(), before);
  });

  it("sorts, keeps companion files with their clip, and puts everything back", () => {
    const before = tree();
    const { confirm } = sortPlan(id, choices);
    const r = sortApply(id, { confirm });
    assert.equal(r.moved, 3);
    assert.equal(readFileSync(join(dir, "Talking head", "2026-12-14_cafe-window-talking-head_01.mov"), "utf8"), "content of IMG_1.mov");
    assert.ok(existsSync(join(dir, "Talking head", "2026-12-14_cafe-window-talking-head_01.aae")));
    assert.ok(existsSync(join(dir, "pic.jpg")));
    assert.ok(existsSync(r.undo_log));
    assert.throws(() => sortApply(id, { confirm }), { code: "already_sorted" });
    const u = sortUndo(id);
    assert.deepEqual([u.restored, u.kept], [4, []]);
    assert.deepEqual(tree(), before, "folders it made are gone too");
    assert.throws(() => sortUndo(id), { code: "nothing_to_undo" });
  });

  it("never replaces a file, going in or coming back", () => {
    const { confirm } = sortPlan(id, choices);
    mkdirSync(join(dir, "Music"));
    const music = join(dir, "Music", "2026-12-14_song-music_01.mp3");
    writeFileSync(music, "someone else's");
    writeFileSync(join(dir, "IMG_2.mov"), "changed since the scan");
    const r = sortApply(id, { confirm });
    assert.equal(r.moved, 1);
    assert.deepEqual(r.skipped.map((s) => s.name).sort(), ["IMG_2.mov", "song.mp3"]);
    assert.equal(readFileSync(music, "utf8"), "someone else's");
    writeFileSync(join(dir, "IMG_1.mov"), "a new file with the old name");
    const u = sortUndo(id);
    assert.ok(u.kept.some((k) => /old name/.test(k.why)));
    assert.equal(readFileSync(join(dir, "IMG_1.mov"), "utf8"), "a new file with the old name");
    assert.equal(readFileSync(music, "utf8"), "someone else's");
    assert.ok(existsSync(join(dir, "Talking head", "2026-12-14_cafe-window-talking-head_01.mov")), "still there to try again");
  });

  it("uses the person's own folders, and only those", () => {
    const own = { ...scan, own_folders: ["Client A", "Other"] };
    const { moves, problems } = buildSortPlan(own, [{ n: 1, category: "client a", name: "shop front" }, { n: 2, category: "../elsewhere" }, { n: 3, category: "Other" }, { n: 4, category: "Other" }]);
    assert.equal(moves[0].to, join(dir, "Client A", "2026-12-14_shop-front_01.mov"));
    assert.equal(problems.length, 1);
    const notes = join(process.env.REEL_STUDIO_HOME, "Projects", "_sorts", id, "scan.json");
    writeFileSync(notes, JSON.stringify(own));
    const p = sortPlan(id, [{ n: 1, category: "nope" }]);
    assert.equal(p.confirm, null, "a plan with a problem can't be approved");
    assert.throws(() => sortApply(id, { confirm: p.confirm }), { code: "not_approved" });
    for (const bad of ["a/b", "..", "con", "x:y", "", "end."]) assert.equal(safeFolder(bad), null, bad);
  });

  it("won't sort the home folder, a disk, or the studio's own folders", () => {
    for (const d of [homedir(), "/", join(process.env.REEL_STUDIO_HOME, "Projects"), join(process.env.REEL_STUDIO_HOME, "..")]) assert.throws(() => checkFolder(d), { code: "sort_protected" }, d);
    const link = join(tempDir().dir, "link");
    symlinkSync(join(process.env.REEL_STUDIO_HOME, "Projects"), link);
    assert.throws(() => checkFolder(link), { code: "sort_protected" });
    assert.equal(checkFolder(dir), dir);
  });

  it("makes a sensible first guess", () => {
    const g = (f) => guess(f).category;
    assert.equal(g({ kind: "video", name: "a.mov", face_share: 0.9, sound: "voice-like" }), "talking-head");
    assert.equal(g({ kind: "video", name: "a.mov", face_share: 0, sound: "steady" }), "b-roll");
    assert.equal(g({ kind: "image", name: "Screenshot 2.png", ext: ".png" }), "screenshots");
    assert.equal(g({ kind: "image", name: "a.jpg", ext: ".jpg" }), "photos");
    assert.equal(g({ kind: "audio", name: "a.mp3", duration: 120, sound: "steady" }), "music");
    assert.equal(g({ kind: "audio", name: "a.wav", duration: 1 }), "sound-effects");
    assert.equal(soundOf(Array.from({ length: 100 }, (_, i) => (i % 3 ? -20 : -55))), "voice-like");
    assert.equal(soundOf(Array(100).fill(-20)), "steady");
    assert.equal(soundOf(Array(100).fill(-90)), "silent");
  });
});
