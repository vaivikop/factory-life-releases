# Privacy

**FACTORY LIFE sends nothing about you or your game before you say yes.** It asks once whether it may send numbers about how the game is played, and “No” is as easy as “Yes”. It has no account and no advertising, and it works without the internet.

## Numbers about how the game is played

From version 1.5.1 on, the main menu of the Windows program asks once whether it may send them. Before a “Yes” nothing is sent, and nothing in the game depends on your answer. “See everything that is sent” shows each line as it is.

| What | Why |
|---|---|
| A random number that stands for your game, made after your “Yes”, and another one for each start | To see whether people come back. There is no name, no mail address and no serial number |
| Version of the game and of Windows, graphics card, memory, size of the picture | To know which computers have trouble |
| Pictures a second, the graphics level, seconds of loading | To make it faster where it is slow |
| Minutes, level, finished orders, money in the game, how far the first steps have been done, the kind of game, how many friends play along | To see where it is fun, and where people stop |
| How often something was done, like “started a machine: 30” | To see what nobody finds |
| Errors of the program, without the names of your folders | To correct them |

It goes to the server of the game about a minute after the start, every five minutes, and when the game is closed. Nothing you type is in it: no names of companies or players, no texts. Your internet address is only used for an hour to keep machines out, and is never written down. The way there goes through Cloudflare. Only I look at the numbers, and nobody gets them.

**You can change your mind at any time:** Settings, Game, **Send how I play**. Switching it off deletes everything that was sent. What has not been used for 18 months is deleted by itself. The version in the browser sends nothing at all.

## When you get the game

The website may ask for your name, your mail address and what the finished game may cost, before it sends you a link. [What is stored there, and how to delete it](https://vaivikop.github.io/factory-life-releases/privacy.html). The game does not know about that, and the two are never put together.

## New versions

When the Windows program starts, it asks GitHub once whether there is a newer version. Like with every visit to a web page, GitHub sees your internet address then, and the [privacy statement of GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) applies. I do not get to see who asked. Nothing is downloaded before you choose **Update now**.

You can switch that off: Settings, Game, **Look for a new version at the start**. Without that and without the numbers, the program does not use the network by itself at all.

## When you play with friends

Only when you press **Play together** and host or join a game:

- **The server of the game introduces you.** It gets the code, and from each of you a short technical description of how your computer can be reached, with its internet address. That stays in memory for a few minutes and is never written down. The way there goes through Cloudflare
- **To find that address,** your computer asks a server of Cloudflare or Google. Both see the address, and nothing about the game
- **Then you are connected directly and encrypted.** Your name in the game, your colour, and what you do in the factory go to your friends only. **Their computers see your internet address, and yours sees theirs.** That tells roughly where somebody lives, so play with people you know
- **Talking (from version 1.9.3 on):** your voice takes the same direct and encrypted way to your friends. It never reaches the server, and the game records nothing. The microphone stays off until you press the key for talking, try it in the settings, or choose “Always on” there yourself, and it is switched off again when you leave
- **If no direct way exists,** a relay of Cloudflare may pass the encrypted data on

The host's computer remembers which friends it has let in, for as long as the game is open.

### A factory that stays for all of you

From version 1.7.1 on, a factory that you make for friends is saved on the server of the game, so that each of you can go on with it. The game tells you this once before the first one. Nothing of a career that you play alone goes there.

| What is on the server | Why |
|---|---|
| The factory itself, as in any saved game, with up to ten older versions and one for each of the last 14 days. In it are the name of the company and what you have written in the game | So that everybody finds it as it was left, and one can go back |
| For everybody who belongs to it: the name in the game, the colour, the figure, and when they were last in it | For your list of factories |
| What happened in it: minutes played, orders shipped, what was bought, the level | “While you were away” |
| A checksum of a secret number that your game has made up | To know you again. The number itself is not stored, and nobody can work it out from the checksum |
| The name and the colour of somebody who has asked to come in, for 30 days | So that you can say yes or no later |

No mail address, no internet address, and nothing about your computer. Everybody who belongs to a factory sees the names and what happened. **Whoever knows the code can only ask to come in.** One of you has to say yes once.

- **Leave** takes you off the list at once, with your name in the older versions. What you have built, and names that stand in the saved factory itself, stay with the others
- **Delete factory**, for its owner, removes all of that from the server at once. Copies on the computers of your friends stay there
- What nobody has opened for a year is deleted by itself
- Every night the server makes a backup of its database, in case it breaks. The newest version of your factory is in it as well. These files are kept until I delete them, and nobody looks into them for anything else. Write to me if yours should go from there too

## What is stored on your computer

| What | Where in Windows | In a browser |
|---|---|---|
| Saved games and older copies of them | `%APPDATA%\FACTORY LIFE\saves` | storage of the page |
| Settings, size of the window | `%APPDATA%\FACTORY LIFE` | storage of the page |
| Minutes of play, days, levels and finished orders, your answer about the numbers, and when the game may ask for your opinion again | `community.json` in the same folder | storage of the page |
| Projects of the engineering studio | the same folder | storage of the page |
| A short log for finding faults, at most 0.8 MB | `%APPDATA%\FACTORY LIFE\logs` | none |

The log contains the version of the game and of Windows, and errors. Your Windows name and mail addresses are taken out before anything is written.

Removing the game keeps this folder. Delete it by hand if you want everything gone.

## When you write to me

Reviews, bug reports and ideas are voluntary, and the game shows you the whole text before anything leaves your computer. Whoever plays regularly is asked a few short questions in the main menu now and then. What you tick there is sent when you press “Send”, with your level, your minutes of play and the version, and “Never ask” ends it.

- **With “Send” (from version 1.4.1):** the program brings your text to the server of the game, together with the version, the technical details if you have switched them on, and your mail address if you want an answer. Only I read it. A friend looks after the server for me, and the way there goes through Cloudflare. It stays until you ask me to delete it. If you delete yourself with the link in your download mail, what you have sent with the same address goes too.
- **By mail:** your own mail program opens with the text. You press Send, or not. I then see your mail address and what you wrote. I use it to answer and to improve the game, and I delete your mail if you ask me to.
- **On GitHub:** your browser opens a form there. You need an account at GitHub, everybody can read what you post, and the [privacy statement of GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) applies.
- **Technical details** (version of Windows, processor, memory, graphics card, settings, size of your factory, and if you want the end of the log) are only added when you switch them on, and you can read them first. No serial numbers, no addresses, no files.
- **Pictures** are only made when you press the button, and saved on your computer.

## Contact

Vaivik Shah, shahvaivik@gmail.com

Last changed: 2026-12-28
