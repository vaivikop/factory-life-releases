# Getting started

## Install

1. Download `FACTORY-LIFE-Setup.exe` from the [download page](https://vaivikop.github.io/factory-life-releases/) and open it.
2. Choose a folder, or keep the one it suggests. No administrator password is needed.
3. Start FACTORY LIFE from the Start menu.

Or take `FACTORY-LIFE-Portable.exe`: put it anywhere and open it. It unpacks itself at every start, which takes a few seconds. Both versions keep saved games in the same folder, `%APPDATA%\FACTORY LIFE\saves`.

The first start takes several seconds longer, because the graphics driver prepares the game. You can use the menu meanwhile.

### Windows warns me

Windows shows **"Windows protected your PC"** for every program that has no paid signature and is still new. FACTORY LIFE has none yet. Before you go on, check that the file is really the one from here:

1. Open PowerShell in the folder with the file and type
   ```powershell
   Get-FileHash .\FACTORY-LIFE-Setup.exe -Algorithm SHA256
   ```
2. Compare the result with `SHA256SUMS.txt` in the release. Every letter has to be the same.
3. If it is, choose **More info** and **Run anyway**. If it is not, delete the file and download it again.

If there is no **Run anyway**, it is [Smart App Control](TROUBLESHOOTING.md#smart-app-control-blocks-the-game).

A checksum shows that the file arrived as it was published. It does not replace a signature. If your virus scanner names a **specific** threat, do not run the file, and please tell me.

## The first order

The guide at the top left always says what comes next, and an arrow shows where.

1. **New game.** You stand in front of the hall. Go in through the front door and switch on the light.
2. **Office computer:** open Orders and accept the first one, then Suppliers and order the material.
3. **Open the shutter.** A van brings steel strips and cartons to the yellow zone.
4. **Cut.** Carry the bin to the saw, put it on the blue tray, switch the power on, step up and press E. Push the bar to the stop, pull the blade down.
5. **Drill, then inspect.** Throw out parts with a crack, rust or a dent. What you overlook, the customer sends back, and that costs money and stars.
6. **Pack** a carton, carry it to the goods-out zone, confirm at the post.
7. The van comes, and you are paid.

Then: research Pressing, buy the hydraulic press, and choose its place in the hall.

## Save

The game saves by itself every 20 seconds, with every payment, and when you close it. Esc, **Save game** has three slots of your own. **Load game** in the main menu also exports and imports games, and brings back older copies.

## Change settings

Esc, or the main menu, then **Settings**: quality, window or full screen, frame limit, mouse, every key, volume, rupees or dollars. F11 switches between window and full screen.

## Report something

Main menu or Esc, **Community and support**.

## Remove the game

Windows Settings, Apps, FACTORY LIFE, Uninstall. For the portable version delete the file. Your saved games stay in `%APPDATA%\FACTORY LIFE`. Delete that folder too if you want everything gone.
