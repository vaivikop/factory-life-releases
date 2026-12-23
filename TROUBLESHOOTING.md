# Troubleshooting

**Windows protected your PC.** See [Getting started](GETTING_STARTED.md#windows-warns-me).

## Smart App Control blocks the game

Some computers with Windows 11 have **Smart App Control** switched on. It blocks every program that is unknown and has no paid signature, and it has no "Run anyway". You find it under Windows Security, App & browser control, Smart App Control.

FACTORY LIFE has no signature yet, so it cannot run there, neither installed nor portable. Please do not switch a protection of your computer off just for a game. [Tell me](https://github.com/vaivikop/factory-life-releases/issues/new?template=installation.yml) that it happened to you: how many people it stops decides how soon I solve it.

## The game itself

**It is slow, or the picture is jerky.**
1. Settings, Graphics: "In use now" has to show your graphics card, not the graphics in the processor. If it does not, choose "Fast card" and start again.
2. Choose Low or Medium, or a lower resolution with the slider.
3. Install the newest driver from NVIDIA, AMD or Intel. Laptops: plug in the charger.

**No picture, or it stops while starting.** After two failed starts the game begins with the simplest graphics by itself. You can force that: make a shortcut to FACTORY LIFE.exe and add ` --safe-graphics` at the end of the target.

**"The graphics driver was reset."** Your game was saved. Press Start again, then Continue. If it happens often, update the driver or choose a lower quality.

**The mouse does not turn the view.** Click into the picture. After Esc, Windows needs a second before a game may take the mouse again.

**A saved game is missing or damaged.** The game takes the newest good copy by itself and says so in the main menu. By hand: Load game, "Copies of …", choose one, choose a slot.

**I want to back up my games, or take them to another computer.** Load game, Export writes a file. Import on the other side. Or copy the folder `%APPDATA%\FACTORY LIFE\saves`.

**My games from the browser version.** Open the old version in the browser, Load game, Export. In the Windows version: Load game, Import.

**No sound.** Settings, Sound. Then the volume mixer of Windows.

**It still does not work.** Main menu, Community and support, Report a bug, and switch on the technical details. If the game does not start at all: the log is in `%APPDATA%\FACTORY LIFE\logs`. Send it to shahvaivik@gmail.com, and read it before: it should not contain anything private.
