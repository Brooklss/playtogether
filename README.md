# PlayTogether 🏁

Free multiplayer games that run in the browser. No downloads, no accounts.
Create a room, send the link to friends, and play together.

The first game is **Turbo Trails**, a neon arcade racer:

* drifting with mini-turbos, boost pads, jumps
* 7 power-ups
* AI racers
* four retro sports-car styles with two-tone paint, glowing lights and underglow
* four big maps: **Neon Bay** (a synthwave city at night), **Sunset Coast**,
  **Red Rock Canyon** and **Frostpeak Pass**, plus a small practice track

The second game is **Kindred Skies**, a co-op adventure for two:

* two heroes with different powers: **Rook** is heavy (ground pound, heavy
  plates), **Wren** is light (double jump, glide, freeze time)
* puzzles that need both of you, and every section plays differently: wind
  vents, a gear garden, a crumbling tower, a flat paper-theatre stage
* a boss fight against **the Rustback**, a clockwork crab
* online (one hero each), **split-screen** on one computer, or solo
  (swap heroes with Tab)

**Play now: https://brooklss.github.io/playtogether/**

---

## How to play

1. Open the site, type a name and pick a colour.
2. Click **Create room**, then **🔗 Copy invite link** and send it to friends.
   Friends can also type the 6-letter room code into **Join**.
3. Everyone clicks **I'm ready!** The host picks the options and clicks
   **Start game**. Empty places are filled with AI racers.
4. Vote for a track. The race starts after the countdown.

Or click **Play solo** to race against AI right away.

**Kindred Skies keys** (split-screen):

| Action | Player 1 | Player 2 |
|---|---|---|
| Move | WASD | Arrows |
| Jump (hold: Wren glides) | Space | Enter |
| Dash | Left Shift | Right Shift |
| Power / lever | E | / |
| Turn camera | Q / R or mouse | , / . |

Solo: same as player 1, plus **Tab** to swap heroes. Gamepads and phone touch
controls work too.

| Action | Keyboard | Gamepad | Phone |
|---|---|---|---|
| Accelerate | W / ↑ | RT | GO |
| Brake / reverse | S / ↓ | LT | BRAKE |
| Steer | A D / ← → | Left stick | Steering pad |
| Drift (hold while turning) | Space / Shift | A / RB | DRIFT |
| Use item | E / F / Ctrl | B / X | ITEM |
| Look back | Q / C | Y / LB | |
| Respawn on road | R | Back | |
| Pause menu | Esc | Start | |
| Show FPS/network stats | F3 or ` | | |

**Drift tip:** hold drift while turning. Sparks change from white to blue, then orange,
then purple as the drift goes on. Let go for a speed boost: the longer the drift,
the bigger the boost.

**Graphics:** ⚙ Settings → Quality. *Auto* picks a level for your computer
and lowers it if the game stutters.

---

## Run it on your own computer

You need [Node.js](https://nodejs.org) (the "LTS" version) installed once.
Then, in a terminal inside this folder:

```powershell
npm install
```

```powershell
npm run dev
```

Open the address it prints (usually http://localhost:5173).

* To try multiplayer on one computer, open
  `http://localhost:5173/?net=local` in **two tabs**. Create a room in one and
  join with the code in the other.
* `npm test` runs the automated tests.
* `npm run build` makes the final website in the `dist` folder.

## Put updates online

The website rebuilds itself whenever you push changes to GitHub:

```powershell
git add -A
```

```powershell
git commit -m "Describe your change"
```

```powershell
git push
```

After about 2 minutes the new version is live. You can watch progress in the
repository's **Actions** tab. A red ❌ there means the tests or build failed,
and the live site stays on the previous version.

## Add a new game or a new map

* **New game:** copy `src/games/_template`, rename it, and add one line to
  `src/games/registry.ts`. Step by step: [docs/ADDING_A_GAME.md](docs/ADDING_A_GAME.md).
* **New racing map:** copy a `.json` file in `src/games/racing/maps/` and
  add one line to `maps/index.ts`. Step by step:
  [docs/ADDING_A_MAP.md](docs/ADDING_A_MAP.md).
* **Change the power-ups:** everything is in
  `src/games/racing/config/powerups.ts`.

How multiplayer works, and what to do if friends can't connect:
[docs/NETWORKING.md](docs/NETWORKING.md).

---

## One-time setup (already done)

The GitHub repository (https://github.com/Brooklss/playtogether) exists and
GitHub Pages is set to **GitHub Actions**. Every `git push` publishes a new
version automatically.

### Optional: a relay for friends on strict networks
Most people connect fine. If a friend on school/office Wi-Fi can't join, follow
"Adding a TURN relay" in [docs/NETWORKING.md](docs/NETWORKING.md). It's free,
with a hard monthly cap, so there's no risk of a bill.

## Free-tier limits: what if we go over?

| Service | Free limit | If exceeded |
|---|---|---|
| GitHub Pages hosting | 1 GB site size; 100 GB/month traffic (soft limit) | A player downloads about 0.4 MB per visit, so 100 GB is roughly 200,000 visits a month. Past that, GitHub may email you or slow the site. Nothing is charged. |
| GitHub Actions (deploys) | Free for public repos | — |
| Nostr relays (finding players) | Free, volunteer-run | No account and no limit to hit. If relays are down, joining may fail; try again. |
| STUN (Google/Cloudflare) | Free | — |
| Metered TURN relay (optional) | 20 GB/month | Relay stops until next month; direct connections still work. No bill. |

## Project layout

```
src/platform/   menu, lobby, chat, networking, graphics, input, sound (shared by all games)
src/games/      one folder per game (+ registry.ts)
tests/          automated tests (npm test)
docs/           how-to guides
PLAN.md         technical plan · PROGRESS.md: what's done · CREDITS.md: licences
```

Licence: MIT. All art and sound are generated by code; see [CREDITS.md](CREDITS.md).
