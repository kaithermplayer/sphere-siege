# Sphere Siege - putting it on your site

Four files make the game. Put them in the **root of your GitHub repo**, next to the existing `CNAME` (leave `CNAME` alone):

    index.html   <- replaces your current index.html
    logic.js     <- game rules
    main.js      <- 3D rendering, input, HUD
    audio.js     <- all sound effects + background music (synthesized, no audio files needed)

## Deploy (GitHub Pages)
1. In the repo on github.com: **Add file -> Upload files**, drag all 4 files in (overwrite index.html), commit.
2. **Settings -> Pages**: source = "Deploy from a branch", branch `main`, folder `/ (root)`.
3. Wait ~1 minute, then open your domain. Hard-refresh (Ctrl+Shift+R) if you still see the old page.

## Test on your own PC first
Browsers block ES modules from `file://`, so double-clicking index.html won't work. In the folder run:

    py -m http.server 8000

then open http://localhost:8000

## Controls
| Action | Key |
|---|---|
| Move | W A S D |
| Shoot | Click or Space |
| Shift lock (hides the cursor, camera follows the mouse, tank shoots at the crosshair) | Shift |
| Auto fire | E |
| Spin tank clockwise | Q |
| Face backwards (barrels point away from the cursor; with a shotgun the knockback launches you forward) | F |
| Camera | Right-drag |
| Zoom | Mouse wheel |
| Upgrades / Evolve | 1-6 / 7-8-9 |
| Map | Z |
| Light / dark theme | T |
| Mute all sound | M |
| Settings (render distance, camera speed, sound, theme) | Esc |

## Bullets
- **Bullet Health** is the 6th upgrade (key 6). Bullets from different tanks now collide: each loses health equal to the
  other's, so the bullet with more health survives and the other pops (equal = both pop). Bullets from the same tank pass through each other.
- Shotguns start with the highest bullet health and the biggest pellets, so their shots plow through other bullets.
- Spammers/streamers/miniguns are tighter now, and shotgun pellets leave in an even fan centred on the barrel.
- Edit `pen` (bullet health multiplier), `spread` and `bsize` per class in the `CLASSES` table in `logic.js`.

## Levels
200 levels, about 3.5 million XP in total. Evolution unlock levels: 15, 30, 45, 60, 75, 90, 100, 110, 130 (ULTRA).
To change the XP curve, edit `xpNeed` in `logic.js`. To change a tank's unlock level, edit its `lvl` in the `CLASSES` table.

## Notes
- Browsers only play sound after a click or key press, so the music starts when the player first clicks or types.
- Three.js is loaded from the jsDelivr CDN (see the `importmap` in index.html). To self-host, download
  `three.module.js` into the repo and change that one URL.
- Settings (name, theme, render distance, camera speed, volumes) are saved in each player's browser.
- Single-player against bots. Real multiplayer would need a server (e.g. Node + WebSockets).
