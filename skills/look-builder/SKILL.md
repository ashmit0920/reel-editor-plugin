---
name: look-builder
description: Make or adjust a Reel Studio look (captions, type, colour, pace, motion, sound) from a preset, a pasted reel, or the person's own videos. Use when someone wants their own look, wants to save changes to a look, or wants a look like another reel's.
---

# Look builder (Milestone 3: not built yet)

This part of Reel Studio arrives in Milestone 3. Until then:

- Quick changes to one reel work today from the studio's result screen (bigger or smaller captions,
  less or more sound, calmer or livelier), through `rs.mjs tweak`.
- Say in one line that saving your own look is coming soon, and offer **Back to my reel** /
  **Not now**.

Planned (from the PRD): learn a look from a pasted reel link, from 3 of the person's own videos in
`~/Reel Studio/Portfolio`, or by tweaking a preset with chips (Bigger captions, Warmer colours,
Calmer pace, Less sound), then **Save as my look** into `~/Reel Studio/Looks/<id>/` (look.json +
look.css), validated by `validateLook`.
