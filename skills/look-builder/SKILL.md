---
name: look-builder
description: Make the person's own Reel Studio look (captions, type, colour, pace, motion, sound) from their own reels, from a reel they like, or by saving changes they made to a preset. Use when someone wants their own look, wants a look like another reel's, or wants to keep the changes they made to a look.
---

# Look builder

A look is a whole edit recipe: type, caption style, colours, pace, camera moves and sound. The
person gets their own look in one of three ways. Each one ends with a saved look in
`~/Reel Studio/Looks/<id>/`, which shows up in the look picker next to the four presets.

Scripts do the measuring, building and readability checks. You bring the eye: you look at the
frames and decide what the feel is, then describe it in a short spec.

Run tools the same way as the studio:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/rs.mjs" <command> [args] [-p "<project folder>"]
```

| Command | What it does |
|---|---|
| `study [video…]` | Measures finished reels: the files given, or every video in `~/Reel Studio/Portfolio`. Returns pace (cuts per minute, quiet share), main colours, a mood guess and a frame sheet per reel (`sheet`, 8 frames). Up to 6 reels. |
| `look-options` | The choices a spec may use: type, caption styles, sizes, entrances, highlight styles, paces, sound kits, music. |
| `make-look --spec '<json>'` | Builds an original look from your spec, keeps it readable, saves it. Returns the new look's id. `ok: false` with `hint` lists what to fix in the spec. `"replace": "<id>"` in the spec updates one of the person's own looks in place. |
| `save-look --name "<name>" -p <project>` | Saves the look of this reel, with every change made to it, as the person's own. |
| `look-previews -p <project>` | Every look, the new one included, on a frame of the person's clip: `previews/looks.jpg`. |
| `looks` | Lists every look; built-in ones have `builtin: true`, the rest are the person's own. |

## Start: which way?

If the person came from the studio's result screen after changing a look, go straight to
**Save the changes** below. Otherwise ask:
**From my own reels (Recommended)** / **Like a reel I saw** / **Change a preset**.
- Recommend "From my own reels" only when `~/Reel Studio/Portfolio` has 3 or more videos.
  Otherwise put "Like a reel I saw" first.
- "Change a preset" means making a reel in that preset and using the chips on the result screen
  (Bigger captions, Warmer colours, Calmer pace, Less sound and so on), then **Save as my look**.
  Hand back to the studio skill to do that.

## From my own reels

1. If Portfolio has fewer than 3 videos, say: "Put 3 of your favourite finished reels into the
   Portfolio folder in Reel Studio and I'll learn your style from them." Offer
   **I've added them** / **Open the Portfolio folder** (`open` it) / **Not now**.
2. Status: "Watching your reels…". Run `study`. Read every `sheet` image so you see the frames.
3. Write the spec (see **Writing the spec**). Run `make-look --spec '<json>'`. If it fails, fix
   the spec from `hint` and run it again. Never show the hint to the person.
4. Show the result (see **Showing the new look**).

## Like a reel I saw

The aim is the feel of a reel, never a copy of it.

1. Ask the person to save the video and drop it in the chat, or into any folder they tell you.
   You don't download videos from links: if they paste a link, say "I can't open links to
   videos. Save the video to your computer and drop it here, and I'll take a look." Offer
   **I've saved it** / **Not now**.
2. Status: "Watching that reel…". Run `study "<file>"`. Read its `sheet`.
3. Write the spec. Take the feel only:
   - **Take:** pace, how much text is on screen at once, light or dark text, a surface behind the
     text or none, how big and how loud the type feels, warm or cool colour, busy or calm sound.
   - **Never take:**
     - the creator's name, handle, logo, watermark, sticker art or catchphrase;
     - their exact colour set (move hues and shades, and choose our own highlight from the
       options);
     - their exact layout or font;
     - any words from their video.
   - Name the look after the feel, never after the creator or their channel.
   `make-look` refuses names and end lines that carry handles, links or ©/™/® marks.
4. Run `make-look`, then show the result. Tell the person in one line that the look is original:
   "It has the same energy, in our own type and colours."

## Save the changes (from a reel)

The person changed a look on the result screen and picked **Save as my look**.
1. Offer 3 short names you write from the look's feel and the changes they made, for example
   "Warm Linen", "Slow Sundays", "Soft Focus". Each name has 1–3 words, uses no creator or brand
   names and does not repeat a look they already have. They can type their own under Other.
2. Run `save-look --name "<name>" -p <project>`.
3. Say: "Saved as <name>. It's in your looks for the next reel." Offer **Next clip** /
   **Done for now**.

## Writing the spec

Run `look-options` first, and use only what it lists. A spec looks like this:

```json
{
  "name": "Field Notes",
  "mood": "dry, quick, confident",
  "description": "Short white captions on a dark bar, a lime highlight and a ticking beat.",
  "best_for": ["tips", "how-to", "explainers"],
  "type": { "captions": "grotesk", "titles": "grotesk-bold", "label": "mono", "case": "none", "size": "medium" },
  "captions": { "style": "bar", "words": [2, 4], "entrance": "typewriter", "emphasis": "colour", "position": "lower" },
  "colours": { "surface": "#141414", "text": "#F4F4F0", "highlight": "#C8FF4D" },
  "pace": "fast",
  "sound": { "effects": "crisp", "music": "pulse-minimal" },
  "end_text": "more like this soon"
}
```

How to read the study:
- **Pace.** Start from `summary.pace`. Lower it one step if the frames show long, still shots.
  `fast` also makes the cut Tight and adds a zoom about every 3–4 seconds.
- **Caption style.** Choose from what the frames show:
  - text on a coloured pill → `pill`;
  - on a solid bar → `bar`;
  - big outlined words → `outline`;
  - bare text with a soft shadow → `plain`.
- **Words on screen.** One or two big words at a time → `[1, 2]` with `size: "huge"` and the
  `outline` style. Short lines → `[2, 4]`. Full sentences → `[3, 6]`.
- **Type.** Match the feel, not the exact font:
  - elegant → `serif-italic` titles;
  - friendly → `rounded`;
  - techy → `grotesk` with a `mono` label;
  - loud → `condensed`, upper case;
  - personal touches → a `hand` label.
- **Colours.** Use the reels' `colours` and the frames.
  - A surface colour is fine as is: the builder darkens or lightens it until the text reads.
  - The highlight is checked against the picture and the surface. If it doesn't read, the
    builder chooses the nearest one that does.
- **Sound.** Calm reels → `soft` with `pad-warm`. Upbeat → `playful` with `pluck-bright`.
  Minimal → `crisp` with `pulse-minimal`. High energy → `loud` with `beat-drive`. If the reels
  have no music, use `"music": null`.
- **mood** and **description** are shown to the person in the look picker. Write them in plain
  words, one short line each.

## Showing the new look

- If there is a reel in progress (a project folder), run `look-previews -p <project>`. Show
  `previews/looks.jpg` (read it so it appears inline), and point out the new look by name.
- If there is no reel yet, describe the look in two lines: type, captions, colours, pace and
  sound, in plain words.

Then ask: **Use it for this reel** / **Make changes** / **Keep it for later**.
- Use it → hand back to the studio: `look <id> -p <project>`, then the studio carries on from
  its plan step.
- Make changes → **Bigger captions** / **Warmer colours** / **Calmer pace** / **Different
  highlight**. Adjust the spec, add `"replace": "<the new look's id>"` so the look is updated in place,
  run `make-look` again, then show it again.
- Keep it for later → "It's in your looks for the next reel." Offer **Next clip** /
  **Done for now**.

## Rules
- Never copy another creator's logo, watermark, handle, artwork, words or exact template. A look
  is only measurements and choices drawn from our own fonts, styles and sounds.
- Never change or move the person's reels in Portfolio or Inbox. Studying only reads them.
- Every step that needs the person ends with 2–4 buttons.
- Words to avoid with the person: render, composition, skill, spec, JSON, preset id, study. Say
  "look", "make the video", "your reels".
