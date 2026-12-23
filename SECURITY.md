# Security

**Found a security problem?** Please do not open a public issue. Write to shahvaivik@gmail.com with "SECURITY" in the subject. You get an answer as soon as I have read it, and you are named in the release notes if you want.

Only the newest version gets fixes.

## What the program does and does not do

- The game loads only its own files, and every request of its page to the network is refused.
- A separate part asks GitHub at the start whether there is a new version of this repository. When you choose Update now, it fetches the installer from there over an encrypted connection and compares it with the published checksum before it starts it. This can be switched off in the settings.
- The game runs in a sandbox without access to files, programs or Node. It can ask the program for a short list of things: its own saved games, the window, its log, and to open addresses on this list: this repository on GitHub, and a mail to the developer.
- Saved games are data. They are checked field by field, and nothing in them is executed.
- It never downloads or starts anything else. New versions are only on the [download page](https://vaivikop.github.io/factory-life-releases/) and the [releases page](https://github.com/vaivikop/factory-life-releases/releases) of this repository.

## Check your download

Compare the SHA-256 checksum with `SHA256SUMS.txt` of the release: [how](GETTING_STARTED.md#windows-warns-me). The files are not signed yet.
