# Effects

Small moving pieces from the effects board: 60 of them, in five groups (`creators`, `coaches`,
`youtube`, `brands`, `niches`). Each takes the colours and lettering of the reel's look.

`effects` lists them all; `effects <group>` or `effects <id>` narrows it. Each has `role`, `about`,
`tag`, and `text` (what its words are, how many fit, an example). The board to look at is the
`board` file it returns (`open` it), or the Effects page of the studio page.

## When someone pastes "use effect: <id>"

Look it up with `effects <id>`, decide where it belongs in this reel and what it says, add it to
`plan.json`, run `plan`, then `preview` to show it. If the video already exists: `plan` → `qa` →
`render` → `deliver`. If there's no reel yet, keep it in mind and use it when you write the plan.
An id that isn't on the board: say so and offer two or three close ones.

## In `plan.json`

```json
"effects": [
  { "id": "hook-underline-swipe" },
  { "id": "big-number", "at": "w37", "text": "365 | days of training" },
  { "id": "whip-wipe", "at": "w55" },
  { "id": "progress-line" }
]
```

| Role | Where it goes | `at` | `text` |
|---|---|---|---|
| `hook` | In place of the look's opening card | leave out | leave out to use `hook.text`; give it when `text.parts` is set |
| `title`, `callout` | A clear spot is found for it, like a title | the word it starts on, after the opening line has gone | needed |
| `end` | In place of the look's closing pill | leave out | leave out to use `end_card.text` |
| `transition` | Over the whole picture, for under a second | the first word of the new part | none |
| `overlay` | Over the whole picture, under the captions | the word it starts on, or leave out for the start | none |

- `|` splits the parts: `"before | after"`. `text.help` says what each part is.
- `seconds` (0.3 to 12) changes how long it stays; leave it out to use the effect's own.
- Numbers, prices, names, reviews and quotes must come from what the person said or told you.
  Never make up a statistic, a rating, a discount or a customer's words. If a piece needs one and
  you don't have it, ask, or pick another effect.
- At most one every 8 seconds or so. One opening effect and one good callout beat six.
- Don't use a `title` and an entry in `titles` for the same moment.

`qa` keeps effects off the face. If `stepped_aside.effects_left_off` lists one, there was no clear
spot: move it to another word, or say you left it out.
