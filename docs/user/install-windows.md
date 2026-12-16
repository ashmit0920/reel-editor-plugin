# Setting up Reel Studio on Windows

Reel Studio is made Mac-first; Windows 10 and 11 work with the same steps, and this guide notes
the differences. If anything here doesn't match what you see, please tell us.

**You need:** Windows 10 (version 1803 or newer) or Windows 11, on a normal Intel or AMD PC or a
Windows-on-Arm laptop, about 2 GB of free space, an internet connection for setup, and a Claude
Pro (or higher) plan. You don't need administrator rights.

## 1. Get the Claude desktop app

Download it from claude.ai/download, install it and sign in. The first time you use the **Code**
tab on Windows, Claude may ask you to install **Git for Windows**; that's something Claude itself
needs on Windows, not Reel Studio. Follow its link and accept the defaults.

## 2. Download Reel Studio

Download `reel-studio.zip` into your **Downloads** folder. You don't need to unzip it.

## 3. Ask Claude to install it

In the **Code** tab, choose your user folder (`C:\Users\<you>`) as the folder to work in, and say:

> Install Reel Studio from my Downloads folder

Click **Allow** for each step. Claude gets the same parts as on a Mac (see the table in
[install-mac.md](install-mac.md)), except that the video tools are a bigger download on Windows
(about 120 MB).

Windows differences you may notice:
- **Windows Security** may scan the downloads for a few seconds. That's normal.
- If a window asks whether to allow **PowerShell** or **node.exe** through the firewall, choose
  **Cancel** or **Allow** — either works; Reel Studio doesn't accept connections from other
  computers.
- On Windows-on-Arm laptops the video tools run through Windows' built-in emulation, so making a
  reel is a little slower.
- Everything goes in `C:\Users\<you>\Reel Studio` (your clips and reels) and the hidden
  `C:\Users\<you>\.reel-studio` (the programs).

At the end Claude makes a 10-second test video and tells you either **You're all set** and how
long a reel takes on your PC, or the one thing to fix.

## 4. Make your first reel

Try the sample clip Claude offers, or drop one of your own clips into **Reel Studio › Inbox**,
start a new chat and say **make a reel**. Clips from iPhones (.mov, HEVC) and Android phones
(.mp4) both work.

## Using the Cowork tab instead

Open **Customize › Plugins › Add › Upload plugin**, pick `reel-studio.zip`, then say **set up
Reel Studio**.

## Doing it by hand (only if Claude can't)

If the automatic setup can't finish (for example on a locked-down work PC), you can do the first
part yourself in PowerShell:

1. Unzip: `tar -xf "$env:USERPROFILE\Downloads\reel-studio.zip" -C (New-Item -ItemType Directory -Force "$env:USERPROFILE\.reel-studio\plugin")`
2. Helper program: `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.reel-studio\plugin\scripts\bootstrap.ps1"`
3. Then in Claude say **set up Reel Studio** and it carries on from there.

## If something goes wrong

See [troubleshooting.md](troubleshooting.md).

## Removing Reel Studio

In Claude, say "uninstall the Reel Studio plugin". Then delete `C:\Users\<you>\.reel-studio`.
Your **Reel Studio** folder with your clips and reels stays until you delete it.
