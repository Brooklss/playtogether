# Adding a new game

Every game lives in its own folder under `src/games/`. The platform (menu,
lobby, chat, networking, graphics, sound, controls, loading screen) is shared,
so a new game only has to describe **what happens in the game**.

## The 4 steps

1. **Copy the template.** Duplicate `src/games/_template` and rename the copy,
   e.g. `src/games/tag`.
2. **Give it a name.** In your new `index.ts`, change `id` (short, unique, no
   spaces, e.g. `'tag'`), `name`, `tagline` and `thumbnail` (any CSS gradient).
   For a nicer home-page card you can set `art` (an SVG drawing, see
   `_template/cover.ts`), `accent` (the card's glow colour), and `tags`
   (up to three short words, e.g. `['Party', 'Teams']`). You can also add
   engine-captured hero images at `public/hero/<id>.webp` (1920×1080) and
   `public/hero/<id>-s.webp` (800×450) and add `<id>` to `HERO_IDS` in
   `src/platform/ui/background.ts`.
3. **Register it (one line).** Open `src/games/registry.ts` and add it:

   ```ts
   import tag from './tag';
   export const GAMES = [racing, template, tag];
   ```

4. **Edit `game.ts`.** Run `npm run dev`, pick your game in the menu and click
   *Play solo* to try it. To test multiplayer on one computer, open
   `http://localhost:5173/?net=local` in two tabs: one creates a room, the other
   joins with the code.

## How a game works

`index.ts` is the *registry entry*. It is tiny and always loaded. Its `load()`
function imports the real game code only when someone starts the game, so each
new game adds nothing to the first page load.

`game.ts` exports a class implementing `GameInstance`
(see `src/platform/types.ts`):

| Method | When it's called | What to do |
|---|---|---|
| `init()` | Once, behind the loading screen | Build the scene, load assets, set up the HUD |
| `update(dt)` | 60 times a second (fixed) | Game logic. **Only the host** changes the real game state |
| `render(frameDt, alpha)` | Every screen frame | Move meshes/camera, draw HUD. Never change game state here |
| `serializeState()` | Host, `stateRate` times a second | Pack the game state into a small `Uint8Array` |
| `applyState(bytes)` | Clients, when a snapshot arrives | Unpack it |
| `onPlayerJoin / onPlayerLeave` | A player arrives / leaves | Add or remove their character |
| `onHostChanged(id)` | The host left; someone else took over | If you are the new host, continue simulating from your latest state |
| `dispose()` | Game ends | Free meshes/textures, stop sounds |

### The multiplayer model (host-authoritative)

* One player is the **host**. Their browser runs the real game.
* Everyone else sends **inputs** to the host:
  `ctx.net.sendToHost('in', {x, y})`.
* The host simulates and broadcasts the state automatically. The platform calls
  `serializeState()` at the rate given by `stateRate` in `index.ts`.
* Clients show what the host sends. For a smooth feel, clients can also
  *predict* their own character (see the racing game's `game.ts`).

Use `ctx.net.on('type', (data, fromId) => …)` for your own messages, such as
chat-like events, votes or one-off effects. Messages can be plain objects
(JSON) or `Uint8Array` (binary, more compact). `src/platform/net/codec.ts` has
`BinWriter`/`BinReader` helpers for binary messages.

### What else is in `ctx` (the GameContext)

* `ctx.render`: the renderer. Use `ctx.render.material({...})` for materials
  that follow the quality setting, and `setView(scene, camera)` to show your scene.
  For split-screen pass a list of cameras: `setView(scene, camera, [camA, camB])`
  and read `render.splitRects()` to place each player's HUD (see `src/games/skies`).
* `ctx.input`: unified keyboard/gamepad/touch. `axis('moveX')`, `held('primary')`,
  `consume('secondary')` (true once per press). `setTouchLayout(...)` picks the
  on-screen buttons on phones.
* `ctx.audio`: `sfx('pickup')` and other synthesized sounds, `playMusic(style)`.
* `ctx.hud`: an HTML element over the 3D view for your scoreboard and timers.
* `ctx.options`: what the host picked in the lobby (from your `options` list).
* `ctx.seed`: a random seed shared by all players, for identical random levels.
* `ctx.toast(msg)`, `ctx.loading`, `ctx.returnToLobby()`.

The template (`src/games/_template/game.ts`) uses every one of these in about
200 lines. Read it top to bottom once and you'll know the whole API.

## Tips

* Keep game logic **deterministic and in `update()`**. Keep visuals in `render()`.
* Keep snapshots small. Quantize positions to 16-bit (`BinWriter.q16`).
  Twenty updates a second for 8 players should stay under about 10 KB/s.
* Never trust client messages. The host should clamp and validate every input.
* Add tests in `tests/` for your rules. Run them with `npm test`.
