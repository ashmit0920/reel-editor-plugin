// AC (M5, F16): help is grounded in the plugin's own docs, and a finished reel is reviewed against
// its look's checklist. Plus: every v1.1 feature ships with a guide.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { HELP_PAGES } from "../../scripts/lib/studio-data.mjs";
import { pluginPath, readJson } from "../../scripts/lib/util.mjs";
import { checklist } from "../../scripts/stages/review.mjs";
import { linenLook } from "./helpers.mjs";

const read = (...p) => readFileSync(pluginPath(...p), "utf8");

describe("help", () => {
  it("points at guides that exist, and the page shows all of them", () => {
    const skill = read("skills", "help", "SKILL.md");
    const docs = readdirSync(pluginPath("docs", "user")).filter((f) => f.endsWith(".md"));
    for (const d of docs) {
      assert.ok(skill.includes(`\`${d}\``), `${d} isn't in the help skill`);
      assert.ok(HELP_PAGES[d.replace(".md", "")], `${d} isn't on the studio page`);
    }
    for (const m of skill.matchAll(/`([a-z-]+\.md)`/g)) assert.ok(existsSync(pluginPath("docs", "user", m[1])), m[1]);
  });

  it("documents every new feature", () => {
    const f = read("docs", "user", "features.md");
    for (const h of ["Effects", "Many clips in one look", "Sort your footage", "The studio page", "Help and a second opinion"]) assert.ok(f.includes(`## ${h}`), h);
    const count = readJson(pluginPath("effects", "manifest.json")).effects.length;
    assert.ok(f.includes(`${count} small moving pieces`));
  });

  it("shares one set of design tokens", () => {
    for (const page of [["studio", "index.html"], ["effects", "board.html"]]) assert.match(read(...page), /studio\/tokens\.css/);
    assert.doesNotMatch(read("studio", "studio.css"), /#[0-9a-f]{3,6}\b/i, "colours come from tokens.css");
  });
});

describe("review", () => {
  const base = async () => ({
    look: await linenLook(),
    reel: { duration: 30, titles: [{ kind: "hook", start: 0.15, end: 2.7, text: "a short line" }, { kind: "end", start: 27, end: 30 }], captions: [{ words: [{ em: true }, {}, {}] }] },
    plan: { hook: { show: true, text: "a short line" }, end_card: { show: true, text: "save this" } },
    qa: { passed: true, checked: 9 }, info: { width: 1080, height: 1920, duration: 30 }, loudness: -14.2, srt: true, intact: true, upToDate: true,
  });
  const failed = (items) => items.filter((i) => i.ok === false).map((i) => i.id);

  it("passes a good reel", async () => assert.deepEqual(failed(checklist(await base())), []));

  it("finds what's wrong", async () => {
    const b = await base();
    b.plan.hook.show = false;
    b.reel.titles = [];
    b.info.duration = 200;
    b.loudness = -24;
    b.upToDate = false;
    b.qa = null;
    b.intact = null;
    const items = checklist(b);
    assert.deepEqual(failed(items).sort(), ["clear", "ending", "length", "opening-seen", "sound-level", "up-to-date"]);
    assert.equal(items.find((i) => i.id === "original").ok, null, "says it can't tell");
  });
});
