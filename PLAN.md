# PlayTogether — Plan

A browser game platform (menu, lobby, networking, rendering, input, audio) with
pluggable game modules. First game: **Turbo Trails**, an arcade kart racer.

## Final tech choices

| Area | Choice | Why |
|---|---|---|
| Language | TypeScript | Type safety; easy for others to continue |
| Build | Vite | Fast dev server, code-splitting so maps load on demand |
| Rendering | Three.js (WebGL 2) | Mature, small, runs everywhere. WebGPU left as a future upgrade (see Risks) |
| Vehicle physics | **Custom arcade model** (not Rapier) | See below |
| Multiplayer | Trystero (Nostr relays for signaling) + WebRTC data channels | Free, serverless, no account. Behind a `Transport` interface |
| Hosting | GitHub Pages + GitHub Actions | Free for public repos, auto deploy on push |
| Tests | Vitest | Same config as Vite, runs in Node |
| Assets | **Generated in code** (geometry, textures, sky, sound, music) | Zero licensing risk, tiny download, consistent style |

### Why not Rapier for the car?
Rapier is excellent general physics, but for an *arcade* kart racer:
1. Kart feel (drift, boost, hops) is easier to tune with a hand-written model.
2. Client-side prediction needs to re-simulate your car several times per
   network update. A small pure-function car model makes that trivial; a full
   physics world needs snapshot/restore.
3. It keeps the first download small (Rapier's WASM is ~2 MB).
The platform does not forbid Rapier: a future game (e.g. a physics puzzle) can
import `@dimforge/rapier3d-compat` lazily inside its own module.

### Art style
Stylized low-poly, flat-shaded, vertex-coloured geometry with a gradient sky,
distance fog and warm sun lighting. Cheap to render (no textures to download),
looks clean at any resolution, and scales from Lambert shading (Low) to PBR +
cascaded shadows + bloom + AO (Ultra).

## Folder structure

```
src/
  main.ts                 boot: settings → renderer → menu
  platform/
    types.ts              GameModule / GameInstance / GameContext interfaces
    app.ts                app state machine (menu → lobby → game)
    storage.ts            profile + settings in localStorage
    ui/                   menu, lobby, settings, loading screen, toasts, CSS
    net/                  Transport interface, Trystero + local transports,
                          RoomSession (players, host, chat, migration), binary codec
    render/               RenderCore, quality presets, auto-scaling, post FX, stats
    input/                keyboard, gamepad, touch → actions
    audio/                AudioManager + synth (engine, SFX, music)
    assets/               asset loader (glTF + Meshopt/KTX2 ready)
  games/
    registry.ts           one line per game
    racing/               the racer (sim/ = pure logic, view/ = Three.js, net/)
    _template/            minimal starter game
tests/                    vitest unit tests
docs/                     ADDING_A_GAME.md, ADDING_A_MAP.md, NETWORKING.md
```

## Milestones

- **M1** Project setup, platform shell, menu, a car driving on a test track
- **M2** Arcade physics (drift, boost, jumps), chase camera, full map with laps
- **M3** Lobby + online racing (host authority, prediction, interpolation, migration)
- **M4** Data-driven power-ups (7), AI bots, catch-up weighting
- **M5** Chunk streaming, LOD, instancing, three large themed maps + shortcuts
- **M6** Quality presets + Auto scaling, shadows/bloom/AO/speed blur, sound & music
- **M7** `_template` game, docs, GitHub Actions deploy

## Networking model (summary)
- Room creator = host = authority. Clients send inputs (30 Hz), host simulates at
  60 Hz and broadcasts compact binary snapshots at 20 Hz.
- Own car: client-side prediction + reconciliation. Other cars: 100 ms interpolation.
- Host leaves → the longest-connected remaining player becomes host and continues
  from the last snapshot (all peers are connected to each other in a mesh).
- Player leaves mid-race → a bot drives their car; rejoining reclaims it.
- Anti-cheat: clients only send inputs; host clamps them and owns items/positions.

## Risks
| Risk | Mitigation |
|---|---|
| Strict NAT / firewalls block P2P | Detect `peer-connect-failed`, show a clear message, optional TURN relay in Settings (free tiers documented) |
| Public Nostr relays can be flaky | Trystero uses several relays redundantly; retry + message |
| Old laptops | Auto preset from GPU string + dynamic resolution + preset downgrade |
| Big maps on slow devices | Chunk streaming with per-frame build budget, LOD terrain, instancing, fog |
| WebGPU | Not used yet; WebGL 2 works in all target browsers. Upgrade path documented |
| 8-player full mesh | 28 connections is fine for small data; dedicated server path via Transport interface |
