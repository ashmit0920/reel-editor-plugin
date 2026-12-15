# Cut judgement

The script already removes, per mode: long pauses, ums and uhs, cut-off words, stutters ("I I"),
"you know" / "I mean" used as fillers, breaths and mouth sounds between words, and dead air at the
start and end. Your job is what needs understanding: **which take to keep** and **what isn't part
of the story**.

## What you look for in `words`

1. **Repeated takes.** The speaker starts a sentence, stops, and says it again. Keep the last
   complete take; cut the earlier attempt from its first word to the word before the restart.
   `cuts` lists `retake_candidates` (repeated phrases close together) to help; they are hints,
   not decisions ("open platforms, open standards" is a list, not a retake).
2. **False starts.** A clause abandoned mid-way ("the available not just the availability"): cut
   the abandoned part.
3. **Tangents** — only when the clip is over 60 s after the automatic cut, and only when the
   passage is clearly off the main point, an aside about the recording ("I don't have anything
   prepared"), or a repeated point. Never cut the sentence that gives the reel its point, never
   cut so that a "this" or "that" loses what it refers to, and keep the speaker's conclusion.
4. **Restore** words the script removed that carry meaning, e.g. a "like" that is a real
   comparison, or "you know" that is part of a question. Use `restore` with their ids.

Do not cut to change what the person meant. When unsure, keep it.

## Format

```json
{
  "extra": [
    { "from": "w0", "to": "w2", "reason": "retake" },
    { "from": "w126", "to": "w127", "reason": "false-start" },
    { "from": "w82", "to": "w93", "reason": "tangent" }
  ],
  "restore": ["w140"]
}
```

`from` and `to` are word ids, both included. Reasons: `retake`, `false-start`, `tangent`,
`repeat`, `aside`. Pass it as one argument:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/rs.mjs" cuts -p "<project>" --judgement '<json on one line>'
```

The result has, per mode, `summary.before_s`, `summary.after_s`, `summary.by_reason` (counts) and
`summary.words_removed`. Use the counts for the plain-words summary you show
("2 restarted sentences, 6 long pauses, 3 ums").
