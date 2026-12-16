# Setting up Reel Studio on a Mac

**You need:** a Mac with Apple silicon (M1 or newer) or an Intel chip, macOS 13.5 (Ventura) or
newer, about 2 GB of free space, an internet connection for setup, and a Claude Pro (or higher)
plan. Setup takes 10–20 minutes, mostly downloading. You don't need an administrator password.

## 1. Get the Claude desktop app

Download it from claude.ai/download, open it and sign in.

## 2. Download Reel Studio

Download `reel-studio.zip`. Leave it in your **Downloads** folder. (Safari may unzip it into a
`reel-studio` folder by itself; that's fine too.)

## 3. Ask Claude to install it

In the Claude app, open the **Code** tab, choose your home folder when it asks which folder to
work in, and say:

> Install Reel Studio from my Downloads folder

Claude asks before each download and tells you its size. Click **Allow** (or **Go ahead**) each
time. It gets:

| What | Size | Why |
|---|---|---|
| A helper program (Node.js) | about 50 MB | Reel Studio runs on it. Skipped if your Mac already has a recent one. |
| The video tools (FFmpeg) | about 60 MB | Reading and writing video. Skipped if you already have them. |
| The video engine | about 150 MB | Draws the captions and motion. |
| The browser it makes videos with | about 150 MB | Skipped if you have Google Chrome. |
| The speech-to-text model | about 640 MB | Turns what you say into captions, on your Mac. |

Everything goes in two places in your home folder: a visible **Reel Studio** folder (your clips
and reels) and a hidden `.reel-studio` folder (the programs). Nothing else on your Mac changes.

At the end Claude makes a 10-second test video and tells you either **You're all set** and how
long a reel takes on your Mac, or the one thing to fix.

## 4. Make your first reel

Claude offers a sample clip to try. Or drop one of your own clips into **Reel Studio › Inbox**,
start a new chat and say **make a reel**.

## Using the Cowork tab instead

In the Cowork tab, open **Customize › Plugins**, choose **Add**, then **Upload plugin**, and pick
`reel-studio.zip`. Then say **set up Reel Studio**. The steps are the same.

## If something goes wrong

See [troubleshooting.md](troubleshooting.md). The most common fixes: check your internet
connection, make sure there's 2 GB free, and say **check Reel Studio**.

## Removing Reel Studio

In Claude, say "uninstall the Reel Studio plugin" (or run `/plugin uninstall reel-studio`). Then
delete the hidden `.reel-studio` folder in your home folder (in Finder press Cmd-Shift-. to show
hidden folders). Your **Reel Studio** folder with your clips and reels stays until you delete it.
