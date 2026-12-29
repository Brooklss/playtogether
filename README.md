# PlayTogether

Free multiplayer games that run in the browser. No downloads, no accounts.
Create a room, share the link or QR code with friends, and play together.

The first game is **Turbo Trails**, an arcade racer with realistic cars and crashes:

* eight cars (**Vento**, **Kaido**, **Vento GT**, **Kaido RS**, **Ricochet**, **Lancet**, **Boulder**, **Ironside**), each with its own top speed, acceleration, handling, off-road grip and strength (`config/cars.ts`), and metallic clear-coat paint, live bodywork reflections, working lights, and real dents/scratches on impact
* drifting with 3-stage mini-turbos, boost pads, jumps, knockable cones & snowmen, and 7 power-ups
* AI racers that fill empty seats
* volumetric skies, PBR ground & foliage, filmic grading + motion blur, and synthesized engine/tyre/crash audio
* every car has its own engine, computed cylinder by cylinder while you drive, with a gearbox, turbo, exhaust pops and limiter (`sound/`, `config/engines.ts`)
* seven big maps: **Neon Bay** (rain-slicked city at night with live road reflections), **Sunset Coast**, **Red Rock Canyon**, **Frostpeak Pass**, **Cherry Pass** (blossom and old gates), **Ember Isle** (lava and a volcano) and **Silverbrook Ring** (grand prix in the rain), plus **Practice Ring**

The second game is **Kindred Skies**, a co-op adventure for two:

* two heroes with different powers: **Rook** is heavy (ground pound, heavy plates), **Wren** is light (double jump, glide, freeze time)
* puzzles that need both of you, and every section plays differently: wind vents, a gear garden, a crumbling tower, a flat paper-theatre stage
* a boss fight against **the Rustback**, a clockwork crab
* online (one hero each), **split-screen** on one computer, or solo (swap heroes with Tab)

**Rootlight** is a hand-inked 2D puzzle adventure for two:

* **Burr**, the last Grower: bow, vine, climbing and swimming, and two leaves that wake plants into bridges and ladders
* **Filo**, the last Lamplighter: sword, dash, riding power lines, and one spark that wakes machines
* 12 levels with 4 rooms each (every room is a checkpoint) in a sleeping greenhouse, drowned waterworks, a storm city and the Hush, with a last fight against the Warden
* online, two players on one keyboard, or alone (swap heroes with Q)

**Play now: https://brooklss.github.io/playtogether/**

---

## How to play

1. Open the site, pick a game, type your name and choose a colour.
2. Click **Play with friends** to open a room, then share the invite link (copy link, WhatsApp, or scan the QR code). Friends can also paste the link or type the 6-letter code into **Join**.
3. The host picks the game and options and clicks **Start** (friends can join before or even during a race). Empty seats in Turbo Trails are filled with AI racers.
4. In Turbo Trails, everyone votes for a track from visual map cards; the race begins right after the countdown.

Or click **Play solo** to jump in right away.

**Turbo Trails keys:**

| Action | Keyboard | Gamepad | Phone |
|---|---|---|---|
| Accelerate | W / ↑ | RT | GO |
| Brake / reverse | S / ↓ | LT | BRAKE |
| Steer | A D / ← → | Left stick | Steering pad |
| Drift (hold while turning) | Shift | A / RB | DRIFT |
| Use item | E / F / Ctrl | B / X | ITEM |
| Change camera (chase, cockpit, bonnet, bumper, far) | Space / V | Press right stick | CAMERA |
| Repair the car (slows you down) | T | Press left stick | REPAIR |
| Look back | Q / C | Y / LB | |
| Respawn on road | R | Back | |
| Pause menu | Esc | Start | Pause button (top centre) |
| Show FPS/network stats | F3 or ` | | |

Change these keys and gamepad buttons in **Settings → Controls** (except the menu, stats, and the gamepad's stick and triggers). Kindred Skies and Rootlight have their own fixed keys.

**Damage:** crashes bend the car, knock parts off, and make it slower. Press **T** to repair it on the move, which costs a couple of seconds of speed. Leave it too long and the engine catches fire, then the car explodes.

**Ramps:** hit one fast for a landing boost. Steer hard as you leave the lip to barrel-roll for a bigger one. Twisted ramps, with one side sunk down, always flip the car.

**Drift tip:** hold drift while turning. Sparks and the charge bar shift from white to blue, orange, then purple as the drift builds. Release for a mini-turbo boost.

**Kindred Skies keys** (split-screen):

| Action | Player 1 | Player 2 |
|---|---|---|
| Move | WASD | Arrows |
| Jump (hold: Wren glides) | Space | Enter |
| Dash | Left Shift | Right Shift |
| Power / lever | E | / |
| Turn camera | Q / R or mouse | , / . |

Solo: same as Player 1, plus **Tab** to swap heroes. Gamepads and phone touch controls work too.

**Rootlight keys** (two players, one keyboard):

| Action | Player 1 | Player 2 |
|---|---|---|
| Move, climb, aim | WASD | Arrows |
| Jump | Space | Enter |
| Bow (hold, aim, let go) / sword | F or mouse | . |
| Vine / dash | Left Shift or G | Right Shift |
| Wake a plant / leave the spark | E | / |
| Call the other | C | , |

Alone or online: WASD or arrows, J or the left mouse button for the weapon, and **Q** to swap heroes when alone. Hold **R** to start the room again. Gamepads and phone touch controls work too.

Aiming: with the mouse, hold the button and point; the dots show where the arrow will fly. With keys, hold the weapon key and steer. On a gamepad, use the right stick. On a phone, hold **Bow** and pull. Burr can keep walking while aiming with the mouse, the right stick or a finger. The sword also cuts where the mouse points.

**Graphics:** ⚙ Settings → Quality. *Auto* picks a preset for your GPU and smoothly lowers resolution or preset if the frame rate drops. A device that cannot hold 60 frames a second gets an even 30 instead of a jittery mix, and 60 is tried again later.

---

## Run it on your own computer

You need [Node.js](https://nodejs.org) (the "LTS" version) installed once.
Then, in a terminal inside this folder:

```powershell
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173).

* To try multiplayer on one computer, open `http://localhost:5173/?net=local` in **two tabs**. Create a room in one and join with the code or link in the other.
* `npm test` runs the automated tests.
* `npm run build` typechecks and builds the final site into `dist/`.

## Put updates online

`main` is the live site, so nobody pushes to it directly. Work on your own branch or fork and open a pull request:

```powershell
git checkout -b my-change
git push -u origin my-change
```

GitHub tests every pull request. Once it is green and merged, the new version is live after about 2 minutes (watch the **Actions** tab). Step by step, with the few rules that keep everyone's games safe: [CONTRIBUTING.md](CONTRIBUTING.md).

## Add a new game or a new map

* **New game:** copy `src/games/_template`, rename it, and add one line to `src/games/registry.ts`. Step by step: [docs/ADDING_A_GAME.md](docs/ADDING_A_GAME.md).
* **New racing map:** copy a `.json` file in `src/games/racing/maps/` and add one line to `maps/index.ts`. Step by step: [docs/ADDING_A_MAP.md](docs/ADDING_A_MAP.md).
* **Change the power-ups:** everything is in `src/games/racing/config/powerups.ts`.

How multiplayer works, including automatic relay fallback and optional TURN: [docs/NETWORKING.md](docs/NETWORKING.md).

---

## One-time setup (already done)

The GitHub repository (https://github.com/Brooklss/playtogether) exists and GitHub Pages is set to **GitHub Actions**. Everything merged into `main` is published automatically.

### Optional: a TURN relay for faster relayed play
Joining already works on strict networks (school/office Wi-Fi, mobile data) thanks to built-in encrypted WebSocket relay fallback. If you want even lower latency on strict networks, you can add a free TURN relay (see [docs/NETWORKING.md](docs/NETWORKING.md)).

## Free-tier limits: what if we go over?

| Service | Free limit | If exceeded |
|---|---|---|
| GitHub Pages hosting | 1 GB site size; 100 GB/month traffic (soft limit) | Nothing is charged; GitHub may slow the site or email you. |
| GitHub Actions (deploys) | Free for public repos | — |
| Public MQTT relays (HiveMQ, EMQX, Mosquitto) | Free, shared public brokers | If one broker is busy or down, PlayTogether automatically uses the others. |
| STUN (Google/Cloudflare) | Free | — |
| Metered TURN relay (optional) | 20 GB/month | Relay stops until next month; built-in relay fallback & direct P2P still work. No bill. |

## Project layout

```
src/platform/   menu, lobby, invite/QR, networking, graphics, input, sound (shared by all games)
src/games/      one folder per game (+ registry.ts)
public/         compact game assets (cars, textures, hero & map previews)
scripts/        asset build scripts & decoder copier
tests/          automated tests (npm test)
docs/           how-to guides
PLAN.md         technical plan · PROGRESS.md: what's done · CREDITS.md: licences
```

Licence: MIT. See [CREDITS.md](CREDITS.md) for third-party car mesh & texture attributions.
