---
name: batch
description: Make many reels in one go, all in the same look, with Reel Studio. Use when someone has several clips to turn into reels, wants a week's or a client's clips done together or in one consistent style, or wants to carry on with a batch they started.
---

# Many clips, one look

The person decides three things at the start (which clips, which look, how tight) and approves all
the plans together once. Everything else runs clip by clip. One clip failing never stops the rest.

Run commands as in the reel-studio skill: `sh "${CLAUDE_PLUGIN_ROOT}/scripts/rs" <command>`.

| Command | What it does | Typical time |
|---|---|---|
| `batch start ["<clip>" …] --look <id> [--mode tight\|natural\|keep] [--end-text "<line>"]` | Queues clips; with none given, every new clip in the Inbox (up to 50) | instant |
| `batch prepare [<batch>]` | Copies, listens, trims and drafts a plan for each clip | about 1.5 min per minute of clip |
| `batch skip <batch> <number> …` | Leaves clips out, by their `n` | instant |
| `batch make [<batch>]` | Checks the plans, makes the videos, saves them | about 2.5 min per minute of clip |
| `batch status [<batch>]` | Where every clip is | instant |

`<batch>` is the `batch` id `start` returned; without it, the latest one. `prepare` and `make` can
be stopped and run again: they carry on where they were. `--retry` also has another go at clips
that failed. Run them in the background when there are more than two clips, and check `batch status`.

## The flow

### 1. Clips
Run `doctor`; if it isn't ready, switch to the install skill. Run `inbox`. Say how many new clips
there are and ask: **All of them** / **Let me choose** / **Not now**. For Let me choose, list them
by name and use the ones they pick. With one clip, use the reel-studio skill instead.

### 2. One look
Run `looks`. Clients and series usually have a saved look: when the person has their own looks,
put those first. Ask with one button per look (up to 4), mood in the description. If they want to
see looks on their own video first, do the first clip with the reel-studio skill, save its look,
then come back here with it.

### 3. How tight, for all of them
Ask: **Natural (Recommended)** / **Tight** / **Keep everything**. Recommend the look's own
`pacing.default_cut_mode`. If this is for a client or a series, offer one closing line for every
reel (**Same closing line on all** / **The look's own**) and pass it as `--end-text`.

Run `batch start`, then `batch prepare`. Say how long it will take: "I'm getting 10 clips ready.
That's about 15 minutes, and you can leave me to it."

### 4. Plans: your judgement, on every clip
`status` lists the clips whose plan is still the draft in `plans_to_write`. For each, run `words`
and write `plan.json` following the reel-studio skill's plan guide, then `plan`. Keep the set
consistent: the same kind of opening line, the same number of highlights, the same ending, the same
effects if any. Don't leave drafts; a draft only has the first sentence as its opening line.

If a clip has a repeated take or a false start, add it with `cuts --judgement`, then
`cut --mode <the batch's mode>` before you write its plan.

Show one table: clip, length, opening line, ending. Ask: **Looks good, make them all** /
**Change an opening line** / **Leave some out** / **Stop for now**. For Leave some out, ask which, then run `batch skip`.

### 5. Make them
Run `batch make` ("Making 10 videos… about 25 minutes. They're saved as they finish."). While it
runs you can answer questions; `status` shows how far it is.

### 6. Result
Say how many are done and that they're in Reel Studio › Exports. List any that failed with their
`error` sentence. Ask: **Done** / **Change one** / **Try the ones that failed again** (only when
some did). Change one: go on with that clip's `project` in the reel-studio skill, step 7. Try
again: `batch prepare --retry`, then `batch make --retry`.

## Rules
- The look, cut and closing line are the same for every clip in a batch. A clip that needs
  something different is changed afterwards, on its own.
- Never touch the clips in the Inbox; every reel works on a copy.
- Words to avoid with the person: see the reel-studio skill's copy guide.
