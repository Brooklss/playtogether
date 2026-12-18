# Progress log

## Status: M1–M7 complete, 2 games · live at https://brooklss.github.io/playtogether/

| Milestone | State | Notes |
|---|---|---|
| M1 Platform shell, menu, test track | ✅ | Menu, profile, settings, loading screen, toasts, pause |
| M2 Arcade physics, camera, laps | ✅ | Drift + 3-level mini-turbo, boost pads, ramps, respawn, chase camera with speed FOV/blur |
| M3 Lobby + online multiplayer | ✅ | Trystero/WebRTC, host authority, prediction + reconciliation, interpolation, host migration, reconnect |
| M4 Power-ups + bots | ✅ | 7 data-driven items in `config/powerups.ts`, position-weighted; bots with racing lines, drifting, item use, rubber-banding |
| M5 Big maps + streaming | ✅ | 3 themed maps of 3.3–3.6 km plus practice ring; chunked terrain with LOD, instanced scenery, far-terrain horizon, fog |
| M6 Graphics presets + audio | ✅ | Low/Medium/High/Ultra/Auto, dynamic resolution, CSM shadows, bloom, GTAO, speed blur; synthesized SFX, engine and music |
| M7 Template game, docs, deploy | ✅ | `_template` (Orb Rush), docs/, GitHub Actions workflow |
| Visual upgrade (Dec 2026) | ✅ | Neon home page with game-card carousel; 4 procedural sports-car styles (lofted bodies, clear-coat paint, glowing lights, twin exhaust flames, underglow); textured asphalt + ground, cloudy skies; night map **Neon Bay** (arches, lit skyscrapers, neon signs, wet roads, ground grid, retro sun); neon HUD with drawn power-up icons and speed gauge |

| Game 2: Kindred Skies (Dec 2026) | ✅ | Original 2-player co-op platformer. Asymmetric heroes (Rook: ground pound, heavy plates; Wren: glide, freeze pulse). 6 sections plus a 3-phase boss. Online (each player simulates their own hero, host runs puzzles and the boss), couch split-screen (`setView` with two cameras), or solo hero-swap. All art procedural |

## Verified

* **44 automated tests pass** (`npm test`): binary codec, room codes, lobby
  sync, chat, host migration, reconnect order, duplicate names, lap counting
  (including reversing and cutting), every map builds sensibly and never
  crosses itself, scenery is deterministic and off the road, car physics, bots
  finish a lap on every map, power-up weighting, shields, item roulette, input
  and snapshot encoding, projected finish times. Kindred Skies: every
  checkpoint has ground, jump heights, plates, vents, freeze, moving-platform
  carry, pound and launch pads, boss defeat, knockback, respawn, reset.
* `npm run build`: no TypeScript errors or warnings. The first visit downloads
  ~0.35 MB (gzipped). Each map is ~1 KB more, loaded on demand.
* **In the browser:**
  * Solo races on all maps: countdown, racing, item pickups, positions,
    minimap, results, rematch.
  * Two-tab multiplayer over the local channel and over **real WebRTC via
    public relays**: join by link, chat, ready-up, option sync, map vote,
    race, prediction error ~0.25 m.
  * Host migration mid-race: the remaining player becomes host and the race
    continues.
  * Mobile touch controls in portrait.
  * Low preset: ~40 draw calls, ~32k triangles.
* Performance: on a Radeon 780M (integrated) on the High preset, each part of
  a frame measured ≤ 1.5 ms on the CPU side.

## Fixed during testing

* Scraping along guard rails bled speed every frame. Only real impacts slow
  you down now.
* The race froze for everyone if the host switched browser tabs, because
  browsers stop animation in hidden tabs. A Web Worker ticker now keeps the
  game running.
* The camera jumped when returning to a hidden tab. It now snaps into place.
* Two players with the same name. The host now adds " 2".
* Bots still on track were shown as "DNF". They now get a projected time (~).
* On phones in portrait, the view was too zoomed and name tags were huge.

## Known limitations / ideas for later

* Changing graphics quality mid-race fully applies from the next race.
* Snapshots are ~0.8 KB for 8 karts. They could be halved with more
  quantization if bandwidth ever matters.
* WebGPU renderer not used. WebGL 2 runs everywhere we target.
* Rejoining with the same tab (refresh) reclaims your kart. Joining from a new
  tab counts as a new player.
* Free-roam mode exists but has no extra objectives.
