// AC: every decision point offers buttons; no jargon in user-facing text ("render",
// "composition" and "skill" never appear in what the person reads).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { planMarkdown } from "../../scripts/stages/plan.mjs";
import { pluginPath } from "../../scripts/lib/util.mjs";
import { linenLook } from "./helpers.mjs";

const JARGON = /\b(render\w*|composition\w*|skills?|transcod\w*|proxy|pipeline|lint\w*|json|timeline|crf|ffmpeg|hyperframes|qa)\b/i;
const read = (...p) => readFileSync(pluginPath(...p), "utf8");

/** What the person sees: button labels (**bold**) and quoted lines ("…" or “…”) in the flow. */
function userFacing(md) {
  const bold = [...md.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
  const quoted = [...md.matchAll(/(?:^|[\s(])"([^"\n]{12,})"/g), ...md.matchAll(/“([^”\n]{12,})”/g)].map((m) => m[1]);
  return [...bold, ...quoted];
}

describe("buttons at every decision point", () => {
  const skill = read("skills", "reel-studio", "SKILL.md");
  const flow = skill.slice(skill.indexOf("## The flow"), skill.indexOf("## Changes after"));

  it("ends each of the four decisions with 2–4 buttons", () => {
    for (const heading of ["### 3. Pick a look", "### 4. Cut review", "### 5. Plan", "### 7. Result"]) {
      const start = flow.indexOf(heading);
      assert.ok(start >= 0, `${heading} missing`);
      const section = flow.slice(start, flow.indexOf("\n### ", start + 4) === -1 ? undefined : flow.indexOf("\n### ", start + 4));
      const ask = section.split("\n").find((l) => /^Ask:/.test(l.trim()) || /\bAsk:/.test(l));
      assert.ok(ask, `${heading} has no Ask: line`);
      // An Ask line can wrap onto following lines; it ends at a blank line or a list of follow-ups.
      const lines = section.slice(section.indexOf(ask)).split("\n");
      const end = lines.findIndex((l, i) => i > 0 && (!l.trim() || /^\s*- /.test(l)));
      const para = lines.slice(0, end === -1 ? undefined : end).join("\n");
      const n = (para.match(/\*\*[^*]+\*\*/g) || []).length;
      assert.ok(n >= 2 && n <= 4, `${heading}: ${n} buttons`);
    }
  });

  it("offers buttons wherever the studio stops and waits", () => {
    for (const line of flow.split("\n")) {
      if (/\b(Offer|offer)\b/.test(line) && !/offer 3 alternatives/.test(line)) {
        const para = flow.slice(flow.indexOf(line)).split("\n\n")[0];
        assert.ok((para.match(/\*\*[^*]+\*\*/g) || []).length >= 2, `no buttons: ${line.trim()}`);
      }
    }
  });

  it("offers buttons at every step of the look builder", () => {
    const builder = read("skills", "look-builder", "SKILL.md");
    for (const line of builder.split("\n")) {
      if (/\b(Offer|offer|ask:|Ask:)\b/.test(line) && !/Offer 3 short names/.test(line)) {
        const para = builder.slice(builder.indexOf(line)).split("\n\n")[0];
        assert.ok((para.match(/\*\*[^*]+\*\*/g) || []).length >= 2, `no buttons: ${line.trim()}`);
      }
    }
  });

  for (const name of ["batch", "footage-sorter", "help"]) {
    it(`offers buttons at every step of ${name}`, () => {
      const md = read("skills", name, "SKILL.md");
      assert.match(md, /^---\nname: /);
      for (const para of md.split("\n\n")) if (/\b[Aa]sk:/.test(para)) assert.ok((para.match(/\*\*[^*]+\*\*/g) || []).length >= 2, `no buttons: ${para.slice(0, 80)}`);
    });
  }

  it("never asks the person to download from a link, and guards other creators' work", () => {
    const builder = read("skills", "look-builder", "SKILL.md");
    assert.match(builder, /don't download videos from links/);
    assert.match(builder, /Never copy another creator's logo, watermark, handle/);
  });

  it("asks for a choice on every failure", () => {
    assert.match(skill, /\*\*Try again\*\* \/ \*\*Stop for now\*\*/);
  });
});

describe("no jargon in what the person reads", () => {
  for (const file of [["skills", "reel-studio", "SKILL.md"], ["skills", "install", "SKILL.md"], ["skills", "look-builder", "SKILL.md"], ["skills", "batch", "SKILL.md"], ["skills", "footage-sorter", "SKILL.md"], ["skills", "help", "SKILL.md"], ["docs", "user", "features.md"], ["skills", "reel-studio", "references", "copy.md"]]) {
    it(`${file.join("/")}`, () => {
      let md = read(...file);
      // The copy guide's "Don't say" column names the jargon on purpose.
      md = md.replace(/\| Don't say[\s\S]*?\n\n/, "");
      // Setup has to name FFmpeg and Node.js: they are what the person installs.
      const allowed = file.includes("install") ? /\b(ffmpeg)\b/gi : null;
      for (const text of userFacing(md)) assert.doesNotMatch(allowed ? text.replace(allowed, "") : text, JARGON, `"${text}"`);
    });
  }

  it("on the studio page and the effects board", () => {
    const said = ["app.js", "board.js"].flatMap((f) => [...read("studio", f).matchAll(/"([^"\n]*)"/g)].map((m) => m[1])).filter((t) => t.includes(" "));
    assert.ok(said.length > 30);
    for (const t of [...said, ...JSON.parse(read("effects", "manifest.json")).effects.flatMap((e) => [e.name, e.about])]) assert.doesNotMatch(t, JARGON, t);
  });

  it("in the plan card", async () => {
    const look = await linenLook();
    const plan = { look: "linen", hook: { text: "a hook", show: true }, titles: [{ at: "w1", text: "title" }], highlights: ["w1"], zooms: [{ at: "w1" }], sfx: [], music: true, end_card: { text: "save this", show: true }, caption_fixes: { w2: "x" } };
    const kept = new Map([["w1", { id: "w1", text: "idea", start: 5, end: 5.4 }]]);
    const md = planMarkdown(plan, look, { duration: 61, mode: "natural" }, kept, { probe: { duration: 84 }, cut_mode: "natural" });
    assert.doesNotMatch(md, JARGON);
  });
});
