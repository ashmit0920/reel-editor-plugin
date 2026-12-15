// AC: captions are within 80 ms of the words at word level; no caption exceeds the look's
// maximum words or two lines.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { displayText, groupWords, timeGroups } from "../../scripts/lib/captions.mjs";
import { safeRect, zoneRect } from "../../scripts/lib/layout.mjs";
import { buildSrt } from "../../scripts/stages/render.mjs";
import { fakeWords, linenLook } from "./helpers.mjs";

const TOL = 0.08;

describe("captions", () => {
  let look;
  let words;
  let groups;
  before(async () => {
    look = await linenLook();
    words = fakeWords(600, 11).map((w) => ({ ...w, display: displayText(w.text, look) }));
    const cap = look.captions;
    groups = timeGroups(groupWords(words, { min: cap.words_per_group.min, max: cap.words_per_group.max, maxChars: cap.max_chars }), { leadIn: cap.lead_in, hold: cap.hold, duration: 1e6 });
  });

  it("keeps every word, in order, exactly once", () => {
    const ids = groups.flatMap((g) => g.words.map((w) => w.id));
    assert.deepEqual(ids, words.map((w) => w.id));
  });

  it("never puts more than the look's maximum words in a caption", () => {
    for (const g of groups) assert.ok(g.words.length <= look.captions.words_per_group.max, `${g.words.length} words`);
  });

  it("fits every caption in two lines at the look's smallest size", () => {
    const zone = zoneRect(look.captions.zones[0], safeRect("reels-tiktok"));
    for (const g of groups) {
      const text = g.words.map((w) => w.display).join(" ");
      const width = text.length * look.type.caption_min_size * look.type.char_width.body + g.words.length * look.type.caption_min_size * 0.24;
      assert.ok(width <= zone.w * look.captions.max_lines, `"${text}" needs more than ${look.captions.max_lines} lines`);
    }
  });

  it("shows each word within 80 ms of when it is said", () => {
    for (const g of groups) {
      for (const w of g.words) {
        // Words rise in from 40 ms before they are said, never before their caption appears.
        const shown = Math.max(g.start, w.start - 0.04);
        assert.ok(Math.abs(shown - w.start) <= TOL, `${w.id} shown at ${shown}, said at ${w.start}`);
        assert.ok(g.end >= w.end - TOL, `${w.id} gone at ${g.end}, still being said until ${w.end}`);
      }
    }
  });

  it("shows one caption at a time and never starts at 0", () => {
    assert.ok(groups[0].start >= 0.1);
    for (let i = 1; i < groups.length; i++) assert.ok(groups[i].start >= groups[i - 1].end - 1e-9, `overlap at ${groups[i].start}`);
  });

  it("writes subtitles on the same clock, to the millisecond", () => {
    const reel = { captions: groups.map((g, i) => ({ id: `cap-${i}`, start: g.start, end: g.end, words: g.words.map((w) => ({ id: w.id, text: w.display })) })) };
    const srt = buildSrt(reel, words, { [words[3].id]: "" });
    const blocks = srt.trim().split("\n\n");
    assert.equal(blocks.length, groups.length);
    const [, timing] = blocks[0].split("\n");
    const toS = (s) => { const [h, m, rest] = s.split(":"); const [sec, ms] = rest.split(","); return +h * 3600 + +m * 60 + +sec + +ms / 1000; };
    const [a, b] = timing.split(" --> ").map(toS);
    assert.ok(Math.abs(a - groups[0].start) < 0.001 && Math.abs(b - groups[0].end) < 0.001);
    assert.ok(!srt.includes(` ${words[3].text} `) || words.filter((w) => w.text === words[3].text).length > 1, "hidden word still in subtitles");
  });

  it("keeps captions that stepped aside for the opening line in the subtitles, at speech time", () => {
    const w = [
      { id: "w0", text: "Hi,", start: 0.2, end: 0.5 },
      { id: "w1", text: "I'm", start: 0.55, end: 0.7 },
      { id: "w2", text: "Lindsay.", start: 0.75, end: 1.2 },
      { id: "w3", text: "Today", start: 2.0, end: 2.4 },
      { id: "w4", text: "spacesuits.", start: 2.5, end: 3.4 },
    ];
    const reel = {
      captions: [
        { id: "cap-0", start: 0.14, end: 1.45, hidden: true, yields_to: "ttl-hook", words: w.slice(0, 3) },
        { id: "cap-1", start: 2.75, speech_start: 1.94, end: 3.65, yields_to: "ttl-hook", words: w.slice(3) },
      ],
    };
    const blocks = buildSrt(reel, w).trim().split("\n\n");
    assert.equal(blocks.length, 2, "both captions are in the subtitles");
    assert.match(blocks[0], /00:00:00,140 --> 00:00:01,450\nHi, I'm Lindsay\./);
    assert.match(blocks[1], /00:00:01,940 --> 00:00:03,650/, "subtitles follow the speech, not the screen");
  });

  it("applies the look's case and strips punctuation but keeps ? and !", async () => {
    assert.equal(displayText("Works.", look), "works");
    assert.equal(displayText("Who knows?", look), "who knows?");
    assert.equal(displayText("“Open,”", look), "open");
    assert.equal(displayText("NASA.", look), "NASA", "acronyms stay as said");
    assert.equal(displayText("TVs", look), "TVs");
    assert.equal(displayText("I", look), "i", "Linen's lowercase includes i");
    assert.equal(displayText("OK,", look), "OK");
    assert.equal(displayText("Hello", look), "hello");
  });
});
