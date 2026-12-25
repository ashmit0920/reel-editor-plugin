# Questions people ask

**Does my video leave my computer?**
No. Cutting, captions, speech-to-text and making the video all happen on your computer. Claude
sees the words you said (to pick the best cut and the title) and small still pictures from your
clip (to show you the looks) or from the files you ask it to sort, the same way it sees anything you share in a chat.

**Does Reel Studio collect usage data?**
Reel Studio itself sends nothing. The open-source video engine it's built on has optional
anonymous usage reporting; Reel Studio turns it off during setup and also on every single use.
To check, say "check Reel Studio": the line "The engine's usage reporting is off" should be
ticked.

**How long does a reel take?**
It depends on your computer. At the end of setup Reel Studio makes a test video and tells you,
for example "A 60-second clip takes about 4 minutes to make on this computer." On the computer Reel
Studio was tuned on, a 60-second clip takes about 4 minutes; slower computers take
proportionally longer. Claude tells you before each long step.

**Which clips work best?**
One person talking to the camera, 15 seconds to 3 minutes long, filmed upright or sideways on a
phone. Clear speech matters most. Clips up to 10 minutes are accepted.

**Will it change my original clip?**
Never. Reel Studio copies the clip from your Inbox and works on the copy. Finished reels go to
**Reel Studio › Portfolio** and **Exports**.

**What does setup install, and where?**
A helper program (Node.js), the video tools (FFmpeg), the video engine, a browser to make videos
with and a speech-to-text model, all into a hidden `.reel-studio` folder in your home folder.
Each download is checked against a fingerprint fixed in Reel Studio before it's used, so a
changed or damaged download is refused. If you already have recent versions of Node.js or FFmpeg,
those are used instead. No administrator rights are needed, and nothing system-wide changes.

**What happens when Reel Studio updates?**
The next time you make a reel, it makes a quick test video first to check everything still
works, then carries on.

**Can I use it without the internet?**
After setup, yes. Making reels needs no internet connection, though Claude itself does.

**What's the sample clip?**
A short public-domain clip from NASA of an astronaut talking to camera, so you can try Reel
Studio before you film anything.

**What does the footage sorter do to my files?**
It renames them and moves them into folders, only after you approve the table, and it keeps a list
so everything can be put back. It never deletes, replaces or edits a file.

**Can someone else open the studio page?**
No. It answers only your own computer, and only the page Claude opened for you.

**Can I use the effects in reels I'm paid to make?**
The effects were drawn for Reel Studio and use its own bundled fonts, so nothing in them belongs to
someone else.
