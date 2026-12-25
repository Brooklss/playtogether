# Progress log

## Status: M1–M7 + Realism & Online Overhaul complete, 4 games · live at https://brooklss.github.io/playtogether/

| Milestone | State | Notes |
|---|---|---|
| M1 Platform shell, menu, test track | ✅ | Menu, profile, settings, loading screen, toasts, pause |
| M2 Arcade physics, camera, laps | ✅ | Drift + 3-level mini-turbo, boost pads, ramps, respawn, spring-damped chase camera |
| M3 Lobby + online multiplayer | ✅ | Host authority, prediction + reconciliation, adaptive interpolation, host migration, reconnect |
| M4 Power-ups + bots | ✅ | 7 data-driven items in `config/powerups.ts`, position-weighted; bots with racing lines, drifting, item use, rubber-banding |
| M5 Big maps + streaming | ✅ | themed maps plus Practice Ring; chunked terrain with LOD, instanced foliage/buildings/props, far horizon |
| M6 Graphics presets + audio | ✅ | Low/Medium/High/Ultra/Auto, dynamic resolution, CSM shadows, filmic post-processing + motion blur, synthesized car/SFX/music audio |
| M7 Template game, docs, deploy | ✅ | `_template` (Orb Rush), docs/, GitHub Actions deploy to GitHub Pages |
| Game 2: Kindred Skies (Dec 2026) | ✅ | Original 2-player co-op platformer. Asymmetric heroes (Rook: ground pound, heavy plates; Wren: glide, freeze pulse). 6 sections plus a 3-phase boss. Online, couch split-screen, or solo hero-swap. All art procedural |
| Game: Rootlight (Dec 2026) | ✅ | Original hand-inked 2D co-op adventure. Burr (bow, vine, plants) and Filo (sword, dash, spark). 4 missions, 12 levels, 48 rooms, a boss, story and ending. Quick, exact controls with free aim, and heroes with a full set of hand-posed moves. Online with rollback, two on one keyboard, or alone. All pictures and sounds made in code. Every room is played to the end by the tests (`scripts/rootlight-solve.mjs`) |
| Turbo Trails realism & online reliability overhaul (Dec 2026) | ✅ | Compact Meshopt 3D car bodies (`coupe.glb`, `rally.glb`) with metallic clear-coat paint, live cubemap reflections, and dynamic crash dents/scratches; volumetric sky/atmosphere, planar wet-road reflections on Neon Bay, PBR terrain/foliage/buildings, knockable cones/snowmen, synthesized engine/tyre/crash audio; replaced Trystero/Nostr with custom encrypted MQTT-over-WebSocket relays + background WebRTC upgrade & automatic fallback (`onlineTransport.ts`, `wire.ts`); photographic landing page & lobby with hero captures (`racing.webp`, `skies.webp`), QR codes & WhatsApp invites; photographic track vote cards; refreshed mobile touch controls with pause button |
| Racing look, fifth car and frame pacing (Dec 2026) | ✅ | Self-hosted Barlow / Barlow Condensed type and a slanted-plate motorsport theme across menu, lobby, loading and results; new race HUD (240 km/h dial with gear, start lights, drift-boost meter, best lap, heading arrow on the map, boost glow) that only touches the page when a value changes; car picker on the home page (`GameModule.looks`, sent with the lobby hello) and a fifth car, Ricochet, a numbered stock-car kit and livery on the saloon body (`config/cars.ts`, `stockKit()`); grass tiles, ground squares and street-light picking spread over frames; live reflections every other frame on Medium; dynamic resolution takes back a step that made nothing faster, so a browser frame cap no longer drags quality down; F3 counts every draw of the frame |
| Racing engines, three cars, three maps (Dec 2026) | ✅ | Engine sound computed cylinder by cylinder in an audio worklet (firing order, exhaust pipes, turbo, limiter, gear changes; looped fallback without worklets), one engine per car (`sound/`, `config/engines.ts`); own car bodies Lancet, Boulder and Ironside built from formulas (`scripts/build-own-racing-cars.mjs`), each with its own cockpit, loose parts and damage; maps Cherry Pass, Ember Isle and Silverbrook Ring with cherry trees, pagodas, torii gates, lava, a volcano, basalt, grandstands, tyre walls, floodlights, petals, embers and rain (drops on the graphics card, rings in puddles, spray behind the wheels); vote cards in an even grid |
| Garage and car parts (Dec 2026) | ✅ | Garage screen with a live 3D turntable of your car (`ui/garage.ts`, `view/garage.ts`, `GameModule.preview`). Parts: livery, rims, rockets (twin, jet turbine, side boosters; they burn when you boost), wings, underglow and boost-flame colour, all looks only. A build is one packed number (`config/cars.ts`, `ui/looks.ts`) sent with the lobby hello; AI drivers turn up with parts of their own |
| Game 3: Crownbreakers (Dec 2026) | 🚧 | Original 1v1 fighter. Six original heroes (Ironroot, Zephyra, Helia, Foldwalker, Tessel, Ramjack) with their own moves, specials and a Crown Art each; deterministic 60 Hz simulation with blocking, throws, combos, projectiles and rounds (`sim/`); computer opponent; online with client prediction and re-simulation, two players on one keyboard, or solo; four stages; fighter and outfit picked on the home page with a live preview. Hero bodies are CC0 sculpted figures (see CREDITS) dressed in code |

## Verified

* **Automated tests pass (`npm test`)**: binary codec, room codes, lobby sync, chat, host migration, reconnect order, duplicate names, MQTT packet framing, multi-relay resilience, reliable ordered delivery under 30% packet loss, latest-only fast channel, outage survival, split-host merging, lap counting, every map builds cleanly with no road crossings, deterministic non-blocking scenery, solid house walls, car physics, bots finish a lap on every map, power-ups, snapshots (including event/entity ID preservation across host migration), and Kindred Skies Chapter 1 gameplay & boss rules.
* **`npm run build`**: clean TypeScript check (`tsc --noEmit`) and Vite production bundle verified in a clean checkout.
* **In the browser:**
  * Landing page & lobby with engine-captured hero banners for both Turbo Trails and Kindred Skies.
  * Track vote screen (desktop, portrait phone, landscape phone) — live 1 s countdown updates without remounting cards, zero touch-control overlap.
  * Phone touch controls in portrait & landscape: circular controls matching theme, non-overlapping HUD/speedometer, working steer/GO/pause menu.
  * Joining mid-race (smooth loading transition directly into live 3D spectating, zero black flash).
  * Host leaving mid-race (seamless host migration, continued racing, preserved event/entity IDs).

## Fixed during testing

* Scraping along guard rails bled speed every frame; only real impacts slow you down now.
* Background-tab throttling froze games for peers; Web Worker tickers (`steadyTimer.ts`, `app.ts`) keep simulation and networking running.
* Dynamic resolution resizing after drawing wiped the freshly rendered frame; performance tracking now runs before drawing.
* Joining a room mid-race could double-start the game and hide the loading screen prematurely; guarded `entering` state and loading ownership.
* Vote screen rebuilt card buttons every second and was overlapped by touch controls on phones; updated vote UI in-place and scoped touch controls to active driving only.
* Landscape phone speedometer overlapped touch `DRIFT`/`GO` buttons; moved clear under the item slot when compact/touch UI is active.
* Host migration could replay `rc:setup` onto remaining guests, reset `nextEventId`/`nextEntityId`, or leave the new host stuck on a guest Results view; all fixed.

## Known limitations / ideas for later

* Changing graphics quality mid-race fully applies from the next race.
* WebGPU renderer not used; WebGL 2 runs everywhere we target.
* Every published version gets new file names and the old files vanish from the site. `src/platform/update.ts` handles pages that were open during an update: they reload themselves and return to the same room, game and options. A dropped connection is retried instead. The small script in `index.html` does the same for the page's own files. Pages from before that (older than 1e01dc7) can't do this, so `scripts/oldPages.ts` puts a small repair file under each of their old file names. Whoever comes back after missing the start by a few seconds gets a new start with everyone in it (`startWithMe` in `session.ts`).
* Rejoining with the same tab (refresh) reclaims your car; joining from a brand-new tab counts as a new player.
* Free-roam mode exists but has no extra objectives.
