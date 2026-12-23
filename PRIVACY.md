# Privacy

**FACTORY LIFE sends nothing about you or your game by itself.** It has no account, no advertising, no statistics and no tracking, and it works without the internet.

## When you get the game

The website may ask for your name, your mail address and what the finished game may cost, before it sends you a link. [What is stored there, and how to delete it](https://vaivikop.github.io/factory-life-releases/privacy.html). The game does not know about that, and never sends anything there.

## New versions

When the Windows program starts, it asks GitHub once whether there is a newer version. Like with every visit to a web page, GitHub sees your internet address then, and the [privacy statement of GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) applies. I do not get to see who asked. Nothing is downloaded before you choose **Update now**.

You can switch that off: Settings, General, **Look for a new version at the start**. Then the program does not use the network at all. The game itself never does: every request of its page is refused.

## What is stored on your computer

| What | Where in Windows | In a browser |
|---|---|---|
| Saved games and older copies of them | `%APPDATA%\FACTORY LIFE\saves` | storage of the page |
| Settings, size of the window | `%APPDATA%\FACTORY LIFE` | storage of the page |
| Minutes of play and finished orders, so that the game asks for a review only once and late | `community.json` in the same folder | storage of the page |
| Projects of the engineering studio | the same folder | storage of the page |
| A short log for finding faults, at most 0.8 MB | `%APPDATA%\FACTORY LIFE\logs` | none |

The log contains the version of the game and of Windows, and errors. Your Windows name and mail addresses are taken out before anything is written.

Removing the game keeps this folder. Delete it by hand if you want everything gone.

## When you write to me

Reviews, bug reports and ideas are voluntary, and the game shows you the whole text before anything leaves your computer.

- **With “Send” (from version 1.4.1):** the program brings your text to the server of the game, together with the version, the technical details if you have switched them on, and your mail address if you want an answer. Only I read it. A friend looks after the server for me, and the way there goes through Cloudflare. It stays until you ask me to delete it. If you delete yourself with the link in your download mail, what you have sent with the same address goes too.
- **By mail:** your own mail program opens with the text. You press Send, or not. I then see your mail address and what you wrote. I use it to answer and to improve the game, and I delete your mail if you ask me to.
- **On GitHub:** your browser opens a form there. You need an account at GitHub, everybody can read what you post, and the [privacy statement of GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) applies.
- **Technical details** (version of Windows, processor, memory, graphics card, settings, size of your factory, and if you want the end of the log) are only added when you switch them on, and you can read them first. No serial numbers, no addresses, no files.
- **Pictures** are only made when you press the button, and saved on your computer.

## Contact

Vaivik Shah, shahvaivik@gmail.com

Last changed: 2026-12-23
