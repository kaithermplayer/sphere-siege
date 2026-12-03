# Diep 3D - putting it on your site

Three files make the game. Put them in the **root of your GitHub repo**, next to the existing `CNAME` (leave `CNAME` alone):

    index.html   <- replaces your current index.html
    logic.js     <- game rules (new)
    main.js      <- 3D rendering, input, HUD (new)

## Deploy (GitHub Pages)
1. In the repo on github.com: **Add file -> Upload files**, drag the 3 files in (overwrite index.html), commit.
2. **Settings -> Pages**: source = "Deploy from a branch", branch = `main`, folder = `/ (root)`. (Likely already set, since you have a CNAME.)
3. Wait ~1 minute, then open your domain. Hard-refresh (Ctrl+Shift+R) if you still see the old page.

## Test on your own PC first
Browsers block ES modules from `file://`, so double-clicking index.html won't work. Instead, in the folder:

    py -m http.server 8000

then open http://localhost:8000

## Notes
- Three.js is loaded from the jsDelivr CDN (see the `importmap` in index.html). To self-host, download
  `three.module.js` into the repo and change that one URL.
- Players' settings (name, render distance, camera speed) are saved in their browser.
- This is a single-player game against bots. Real multiplayer would need a server (e.g. Node + WebSockets).
