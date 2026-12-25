# When something goes wrong

Reel Studio always tells you what happened in one sentence and offers **Try again**. If trying
again doesn't help, find the message below. Each one has a short code that Claude can see; if you
ask Claude "what's the code?", it will tell you.

The full details of every step are saved on your computer: for a reel, in its folder under
**Reel Studio › Projects › (the reel) › logs**; for setup, in the hidden `.reel-studio/logs`
folder in your home folder. If you contact support, attach that folder.

## During setup

| Code | What you see | What to do |
|---|---|---|
| `no_node` | Reel Studio needs a helper program that isn't installed yet. | Say "set up Reel Studio" and allow the helper program download (about 50 MB). |
| `node_broken` | The helper program downloaded but won't start on this computer. | Restart the computer and set up again. On a Mac older than macOS 13.5 (Ventura) or on 32-bit Windows, Reel Studio can't run. |
| `no_space` | I couldn't make a folder in your home folder. | Free up some space (Reel Studio needs about 2 GB) and try again. |
| `download_failed` | I couldn't download the video tools… | Check your internet connection. On a work network, a firewall may block downloads; try at home. |
| `engine_install_failed` | I couldn't download the video engine… | Same as above. |
| `speech_failed` | I couldn't download the speech-to-text model… | Same as above. It's the biggest download (about 640 MB), so a steady connection helps. |
| `browser_failed` | I couldn't set up the browser the studio makes videos with… | Wait a minute and try again. If you have Google Chrome, make sure it opens normally. |
| `checksum_mismatch` | A download didn't match what I expected, so I stopped to keep your computer safe. | Nothing was installed. Try again later; if it keeps happening, your network may be changing downloads (some public Wi-Fi does). |
| `bad_archive` | A download came through damaged. | Try again. |
| `archive_missing_file` | A download didn't contain what I expected. | Try again later, and tell support if it repeats: the download site may have changed. |
| `unsupported_platform` | I can't set up the video tools on this kind of computer yet. | Reel Studio supports Macs (Apple silicon or Intel) and Windows 10/11. On Linux, install FFmpeg yourself and set up again. |
| `engine_unreadable` | The video engine gave an answer I couldn't read. | Try again; if it repeats, set up again. |
| `unknown_step` | I don't know that setup step. | Say "set up Reel Studio" to start setup from the beginning. |

## Adding a clip

| Code | What you see | What to do |
|---|---|---|
| `missing_clip`, `not_found` | I couldn't find that clip / file / video. | Check the clip is still in **Reel Studio › Inbox** and hasn't been renamed or moved. |
| `not_video` | That file doesn't look like a video… | Use the .mov or .mp4 straight from your phone or camera. |
| `no_video` | That file has no picture in it… | It's a sound file. Use the video instead. |
| `no_audio` | That clip has no sound… | Captions come from what you say, so the clip needs sound. |
| `too_short` | That clip is under 3 seconds… | Use a longer clip. |
| `too_long` | That clip is over 10 minutes… | Trim it on your phone to the part you want (the Photos app can do this), then add it again. |
| `copy_mismatch` | The copy of your clip didn't match the original… | Your original is untouched. Try again; if it repeats, check the disk isn't full. |
| `normalise_failed` | I couldn't prepare your clip for editing. | Try again. If the clip plays fine elsewhere, send it to support. |

## Making a reel

| Code | What you see | What to do |
|---|---|---|
| `no_speech`, `transcribe_failed` | I couldn't hear enough speech… / make out the words… | Captions need clear speech. Very quiet clips, music-only clips or heavy background noise don't work well. |
| `cut_failed` | I couldn't make the trimmed version of your clip. | Try again. |
| `not_transcribed`, `missing_inputs`, `no_plan`, `no_look`, `missing_project`, `no_project`, `missing_arg`, `bad_mode` | Some step hasn't run yet, or a reel or look wasn't found. | Say "make a reel" and pick the clip again; Reel Studio carries on from where it stopped. |
| `plan_failed` | I couldn't put together a plan for this reel. | Try again. |
| `previews_failed`, `preview_failed` | I couldn't make the look previews / preview pictures. | Try again; you can also pick a look without seeing previews. |
| `lint_failed` | The reel's layout didn't pass its own checks… | Try again, or pick a different look. |
| `qa_failed`, `qa_not_passed` | Some text kept landing over your face… | Pick **Smaller captions** or a different look, or film with a little more space above your head. |
| `render_failed` | Making the video didn't finish… | Nothing was lost. Close other heavy apps and try again. |
| `render_empty`, `render_mismatch` | The finished video came out empty / wasn't the right size or length… | Try again. If it repeats, run the readiness check ("check Reel Studio"). |
| `not_rendered` | The final video hasn't been made yet. | Finish making the reel first. |
| `no_reels` | There are no videos in your Portfolio folder yet. | Make a reel first, or pick reels from another folder. |

## Looks

| Code | What you see | What to do |
|---|---|---|
| `bad_look` | The look is damaged / part of it doesn't work. | Pick another look. Your own looks are in **Reel Studio › Looks**; delete the broken one and build it again. |
| `bad_spec` | I couldn't build that look. | Try describing it differently, or start from one of the four built-in looks. |
| `bad_tweak`, `unknown_tweak` | That change would break the look / isn't available. | Pick another change. |
| `look_exists`, `missing_name` | A look with that name was just saved / Give your look a name first. | Choose a different name. |
| `not_own_look` | I can only change looks you made. | Save the look as your own first, then change it. |

## Still stuck?

Say "check Reel Studio". It runs the readiness check, makes a 10-second test video and tells you
the one thing to fix.

## Many clips at once

| Code | What you see | What to do |
|---|---|---|
| `no_clips` | There are no new clips in your Inbox to work through. | Add clips to **Reel Studio › Inbox**. Clips that already became a reel don't count as new. |
| `too_many_clips` | That's more than 50 clips… | Do them in two or more batches. |
| `batch_running` | That batch is already running. | Let it finish; ask "how is my batch going?". |
| `no_batch` | I couldn't find that batch. | Start a new one: say "make reels from all my clips". |
| `not_prepared` | This clip needs preparing first. | Say "try the ones that failed again". |

## Effects and the studio page

| Code | What you see | What to do |
|---|---|---|
| `no_effect` | I don't know that effect. | Copy it again from the effects board, all of it. |
| `studio_page_failed` | I couldn't open the studio page… | Try again. Everything on the page can also be done by asking Claude. |

If the page says it has closed, ask Claude to open it again: it closes itself when it isn't used.

## Sorting footage

| Code | What you see | What to do |
|---|---|---|
| `nothing_to_sort` | There are no videos, pictures or sounds in that folder. | Check it's the right folder, or ask to include the folders inside it. |
| `too_many_files` | That folder has more than 300 files… | Sort one of the folders inside it, or split it up. |
| `sort_protected` | That folder is too broad to sort… / I leave Reel Studio's own folders as they are… | Pick the folder your footage is in. |
| `bad_folder_name` | One of those folder names won't work on every computer… | Leave out signs such as / : * and ?. |
| `not_approved`, `no_sort_plan` | The plan needs your OK before I move anything. | Look at the table and press **Looks good, sort them**. |
| `already_sorted` | Those files have already been sorted. | Say "sort this folder" again to start afresh, or "put it all back". |
| `nothing_to_undo`, `no_sort` | Nothing has been moved… | There's nothing to put back. |
