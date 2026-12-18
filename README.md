# Phal Ninja

Fruit-slicing game. Your **phone is the knife**, your **laptop is the screen**.
Point the top of the phone at the laptop to aim, and swing fast to cut. Slow movement does nothing.

## Why there is a "connection is not private" warning (and how to remove it)

Phones only give web pages access to the motion sensors on **HTTPS** pages. When you run the game
on your own computer, the server makes its own certificate, so browsers warn you. Android and desktop
let you click through. **iPhone Safari does not**, so on iPhone use one of the two options below.

### Option A (recommended): deploy it, get a real HTTPS link
1. Push this repo to GitHub.
2. On render.com: New > Web Service > pick your repo.
3. Settings: Build Command `npm install`, Start Command `npm start`, Region Singapore, Free plan.
4. When it is live, open your `https://....onrender.com` address on the laptop and scan the QR code with your phone.

No warning, no same-Wi-Fi requirement, nothing else to set. (Free plans sleep when idle, so the first load
can take about a minute.)

### Option B: run locally, use a free tunnel for the HTTPS address
1. Install `cloudflared` (free, no account for quick tunnels).
2. Terminal 1: `BEHIND_PROXY=1 npm start`  (Windows PowerShell: `$env:BEHIND_PROXY="1"; npm start`)
3. Terminal 2: `cloudflared tunnel --url http://localhost:3000`
4. Open the `https://....trycloudflare.com` address it prints **on the laptop** and scan the QR code.

## Run locally with no setup (Android / desktop)
```
npm install
npm start
```
Open `https://localhost:3000`, accept the warning (Advanced > Proceed), scan the QR code, accept it again on the phone.
Both devices must be on the same Wi-Fi. College Wi-Fi often blocks that, so use your phone hotspot if it fails.

## How to play (camera mode, the easy way)
1. Open the game on the laptop (`npm start`, then the address it prints, or your Render URL).
2. Type your name (and a second name for a duel), then click **Play solo** or **Duel · 2 players**.
3. Allow the camera. Hand tracking loads in a few seconds.
4. Show your hand and point with your **index finger**. The fingertip is the knife. Swipe fast across the fruit to cut.
5. Slice the watermelon to start.

**Solo:** you can miss 6 fruits (shown as X marks), bombs end the game.

**Duel:** stand side by side. Player 1 is on the left, Player 2 on the right. The screen splits in half and both sides get the same fruit.
60 seconds, higher score wins, a bomb costs 5 points. A small camera preview in the corner shows what the game sees. Press **Esc** to change mode.
Shorter duel while testing: add `?t=20` to the address.

Tips: sit facing a window or lamp (not with a window behind you), keep your hand about an arm's length from the laptop, and keep the other hand out of the picture in solo mode.

### Online room: play with friends in different places
Everyone opens the **same website** (your Render address) on their own laptop and uses their own camera.
1. **Host:** type your name, click **Host online room**, allow the camera. You get a 4-letter room code and an invite link.
2. **Friends:** open the invite link (or the site, then type the code), enter their name, click **Join**, allow their camera.
3. Up to 6 players. When everyone is in, the host picks 30, 60 or 90 seconds and clicks **Start match**.
4. Everyone sees a 3-2-1 countdown, and everyone gets exactly the **same fruit** at the same time. A live scoreboard is on screen.
5. When time is up, everyone sees the final ranking and the winner. The host can click **Play again** for a rematch.

Notes: this needs the deployed (Render) website, because friends cannot reach `localhost` on your laptop. Open the site once yourself first (the free plan sleeps and takes about 30 seconds to wake up). Nobody can join a match that has already started. If the host leaves, the next player becomes host.

### Phones as knives (optional)
Click "Use phones as knives instead" on the first screen for the QR-code mode: scan, type a name, enable motion sensors, hold the phone like a knife,
point at the screen and tap Recenter. One phone is solo, two phones make a duel. Needs HTTPS, so use the Render URL on iPhone.


## Tuning (public/index.html)
- `SLICE_SPEED`: how fast a swing must be to cut (default `H * 0.9`; raise it for harder).
- Phone page slider: sensitivity (how much wrist movement covers the screen).

## Files
- `server.js`: serves the pages, QR pairing, relays phone to laptop (Socket.IO). Local HTTPS or hosted HTTP.
- `public/index.html`: the game (laptop)
- `public/controller.html`: the knife (phone)
