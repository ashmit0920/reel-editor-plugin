# The plan (`plan.json`)

Write it in the project folder after the cut is made and the look is chosen. Run `words` first:
plan word ids must be words that **stay** in the cut (not in `{braces}`). `plan` checks the file
and refuses anything that breaks these rules.

```json
{
  "version": 1,
  "look": "linen",
  "hook": { "text": "Wikipedia shouldn't work. It does.", "show": true },
  "titles": [ { "at": "w142", "label": "the bigger idea", "text": "keeping languages alive" } ],
  "highlights": ["w26", "w54", "w77"],
  "zooms": [ { "at": "w54", "kind": "punch" } ],
  "sfx": [],
  "effects": [],
  "music": true,
  "end_card": { "text": "save this for later", "show": true },
  "caption_fixes": { "w103": "downsides", "w104": "" },
  "post_caption": "One or two sentences to post with the reel.",
  "drafted_by": "claude"
}
```

## Field by field

- **look**: the id chosen with `look`.
- **hook.text** — the opening line shown for the first ~2.6 s, over the speaker. It decides
  whether people keep watching. At most the look's `titles.hook.max_words` (Linen: 8). Make a
  promise or a tension from what they actually say: a surprising claim, a question their talk
  answers, a number. Prefer their own words, sharpened. No clickbait they don't deliver, no emoji,
  no hashtags. Lowercase or sentence case per the look (Linen shows it as written).
- **titles**: 0–2 for a 60 s reel, at the start of a new idea (`at` = the first word of that
  idea). `text` at most 5 words; `label` an optional 2–3 word kicker above it. At least 4 s apart,
  and not during the hook.
- **highlights**: words shown in the look's accent style. Content words that carry the point
  (nouns, strong verbs, numbers). About one every 4–6 s; more than one per 2.5 s feels busy.
- **zooms**: `{ "at": id, "kind": "punch" }` on a punchline or key word. One every 15–25 s.
- **sfx**: extra sound cues `{ "at": id, "sound": name }`; the look already adds sounds for the
  opening, titles and ending, so usually leave this empty. Sounds: chime, chime-low, tick, click,
  pop, whoosh, riser, hit.
- **effects**: pieces from the effects board, see [effects.md](effects.md). Usually empty or one.
- **music**: true for a quiet bed under the voice (the look's own music); false for voice only.
- **end_card**: a short closing line (Linen default "save this for later"). `show: false` to skip.
- **caption_fixes**: `{ id: "text" }` to correct a misheard word (at most 3 words), or `""` to
  hide a word from the captions while it is still heard (a kept filler, a stumble). Check names,
  brands and jargon especially.
- **post_caption**: the text to paste when posting: one or two sentences in their voice, no
  hashtag wall (two or three relevant tags at most, only if they fit).
- **drafted_by**: `"claude"`.

`plan --draft` writes a rules-based plan (first short sentence as the hook, no highlights); it
is a fallback and a test fixture, not a substitute for your judgement.
