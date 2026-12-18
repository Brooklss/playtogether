# PlayTogether 🏁

Free multiplayer games that run in the browser. No downloads, no accounts.
Create a room, send the link to friends, and play together.

The first game is **Turbo Trails**, an arcade kart racer:

* drifting with mini-turbos, boost pads, jumps
* 7 power-ups
* AI racers
* three big maps: **Sunset Coast**, **Red Rock Canyon** and **Frostpeak Pass**,
  plus a small practice track

**Play:** `https://<your-github-name>.github.io/<repo-name>/`. This link works
once you finish the setup in *"Things you need to do"* below.

---

## How to play

1. Open the site, type a name and pick a colour.
2. Click **Create room**, then **🔗 Copy invite link** and send it to friends.
   Friends can also type the 6-letter room code into **Join**.
3. Everyone clicks **I'm ready!** The host picks the options and clicks
   **Start game**. Empty places are filled with AI racers.
4. Vote for a track. The race starts after the countdown.

Or click **Play solo** to race against AI right away.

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

## Things you need to do (one time, about 10 minutes)

I can't create accounts or click buttons on websites for you, so these steps
are yours. Everything is free.

### 1. Create a GitHub account
Go to https://github.com/signup and sign up. The free plan is enough.

### 2. Create an empty repository
1. Go to https://github.com/new.
2. **Repository name:** e.g. `playtogether`. This becomes part of your link.
3. Choose **Public**. GitHub Pages is free for public repositories.
4. Do **not** tick "Add a README" or anything else. Click **Create repository**.

### 3. Upload the code
In a terminal inside this folder, run these, replacing `YOUR-NAME`. Git may
open a browser window asking you to sign in to GitHub the first time.

```powershell
git remote add origin https://github.com/YOUR-NAME/playtogether.git
```

```powershell
git push -u origin main
```

### 4. Turn on GitHub Pages
1. In your repository on github.com, click **Settings** (top bar).
2. In the left menu, click **Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Click the **Actions** tab and wait for "Deploy to GitHub Pages" to show a
   green ✓. If it ran before you changed the setting and failed, click it,
   then **Re-run all jobs**.
5. Your game is live at `https://YOUR-NAME.github.io/playtogether/`. 🎉

### 5. (Optional) A relay for friends on strict networks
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
