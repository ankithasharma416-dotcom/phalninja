# Swing Slice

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

## How to play
1. Scan the QR code. The scan card disappears from the laptop as soon as the phone opens the link.
2. On the phone type your **name** and tap Join, then tap **Enable motion sensors** (iPhone asks for permission).
3. Point the top of the phone at the laptop, tap **Recenter**.
4. Slice the watermelon to start.

**One player = solo.** Swing fast to cut. Bombs end the game. You have 3 lives.

**Two players = duel.** After the first player joins, a small QR code appears in the corner of the laptop screen.
The second player scans it, types their name and enables motion. When both are ready, slice the watermelon:
- The screen splits in half, one side per player, with a 3-2-1 countdown.
- Both players get exactly the same fruit at the same time, so it is fair.
- 60 seconds. Higher score wins. A bomb costs you 5 points (it does not end your round) and there are no lives.
- A winner card with the final scores and a running series score (for rematches) is shown at the end.
- If a player leaves mid-duel, the round is cancelled and you return to the menu.

Want a shorter duel while testing? Open the game with `?t=20` on the end of the address (20 seconds).

The phone shows a swing power bar: when it lights up, you are fast enough to cut.
On every phone the screen edge glows when you cut (blue) or hit a bomb (red). Android also vibrates.
iPhone Safari does not allow vibration from web pages, so the glow is the feedback there.

No phone handy? Click "Play with mouse instead".
Keys: **Space** start / restart, **M** mute, **F** fullscreen.

## Tuning (public/index.html)
- `SLICE_SPEED`: how fast a swing must be to cut (default `H * 0.9`; raise it for harder).
- Phone page slider: sensitivity (how much wrist movement covers the screen).

## Files
- `server.js`: serves the pages, QR pairing, relays phone to laptop (Socket.IO). Local HTTPS or hosted HTTP.
- `public/index.html`: the game (laptop)
- `public/controller.html`: the knife (phone)
