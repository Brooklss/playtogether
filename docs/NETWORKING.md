# How multiplayer works (and its honest limits)

## The short version

* There is **no game server**. Players' browsers connect directly over **WebRTC** whenever possible, and automatically fall back to free public **MQTT-over-WebSocket relays** whenever direct peer-to-peer is blocked.
* **Fast, reliable joining:** every browser opens secure WebSockets to three public MQTT relays (`broker.hivemq.com`, `broker.emqx.io`, `test.mosquitto.org` — see `src/platform/net/wire.ts`). Friends land in the lobby about a second after opening an invite link, even on mobile data or school/office Wi-Fi.
* **Privacy:** the room code is stretched with PBKDF2 (SHA-256, 60,000 iterations) into a scrambled topic name and an **AES-GCM 256-bit key**. Everything sent through a relay is encrypted; relays only see scrambled bytes on a scrambled topic.
* **Automatic upgrade & fallback:** in the background, each pair of players negotiates a direct **WebRTC** DataChannel (`src/platform/net/onlineTransport.ts`). Once direct works, traffic switches over seamlessly for lower ping. If direct is blocked or drops, traffic automatically rides the relay without kicking anyone. Important messages are numbered and acknowledged so nothing is lost during switches or brief dropouts.
* **Host authority & migration:** one player is the **host** (the room creator at first). The host runs the real game simulation; everyone else sends inputs and gets 20 snapshots a second back. If the host leaves, the longest-connected player becomes host automatically and the race carries on.
* **Open-link resilience:** if a friend opens an invite link before anyone else is there, they open the room automatically; if two hosts ever meet after a brief offline split, both apply the same deterministic `outranks()` rule (`src/platform/net/session.ts`) to merge into one room.

## Traffic

| What | How often | Size |
|---|---|---|
| Inputs, client → host | ~30 messages/s (batched with overlap) | ~11–75 bytes |
| Snapshot, host → each client | 20/s direct (~16/s rate-limited over relay) | ~0.6–1.0 KB (8 cars + items) |
| Lobby/chat/votes | on change + 4 s heartbeat | small JSON |

A client downloads roughly **12–20 KB/s**. A full 8-player room costs the host around **130 KB/s (~1 Mbit/s)** upload.

## Smoothness tricks

* **Client prediction:** your own car reacts immediately on screen. When the host's snapshot arrives, your browser replays unacknowledged inputs and smoothly blends away any small difference. Press **F3** to see average prediction error and connection path (`direct` or `relay`).
* **Adaptive interpolation:** rival cars are drawn slightly in the past (100–320 ms, adapting automatically to packet jitter) between snapshots so they glide smoothly even over uneven mobile connections.
* **Kindred Skies:** everyone moves their own hero; what you do to the world (freeze, levers, plates, cracked floors, shards) counts at once on your screen and the host confirms it (`src/games/skies/net/sync.ts`). Snapshots carry their time, so late packets don't shake platforms or the boss.
* **Fastest relay:** while two players are on the relays, the fastest relay for that pair is measured and used.
* **Background tabs:** browsers throttle timers and pause `requestAnimationFrame` in hidden tabs. A tiny Web Worker ticker (`src/platform/net/steadyTimer.ts` and `src/platform/app.ts`) keeps both simulation and networking alive if the host switches tabs.

## Cheating

The host decides everything: positions, laps, items, hits. Clients only send inputs, and the host clamps and validates them (`decodeInputs` in `src/games/racing/net/protocol.ts`), so a modified client cannot teleport or spawn items. The host *could* cheat since it is just another browser — normal for free peer-to-peer games among friends.

## Strict networks & optional TURN relay

Because traffic falls back to encrypted HTTPS/WSS MQTT relays automatically, **players behind strict school/office firewalls or symmetric NAT can still join and play with zero setup**.

* *Settings (⚙) → Network →* **Test my network** checks whether your network allows direct WebRTC connections (`checkNatTraversal()`).
* If you want lower latency than the public MQTT relays on strict networks, you can optionally configure a **TURN relay server** (which forwards WebRTC traffic directly):

| Service | Free allowance | What happens if you go over |
|---|---|---|
| **Metered "Open Relay"** (recommended) | 20 GB/month, free account | Hard cap: TURN stops until next month; built-in MQTT relay fallback keeps working. **No bill.** |
| Cloudflare Realtime TURN | 1,000 GB/month | Billed $0.05/GB beyond that (requires a payment method on file). |

### Adding an optional TURN relay

1. Sign up free at https://www.metered.ca/tools/openrelay/ and create an app.
2. Copy the TURN **URL** (prefer `turns:` on port 443), **username**, and **credential**.
3. Either:
   * **Per player:** paste them into *Settings (⚙) → Network → TURN fields* (saved only in that browser). Or:
   * **For everyone:** in your GitHub repository, go to *Settings → Secrets and variables → Actions → Variables* and add `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL`, then re-run the deploy.

> ⚠️ Anything built into a public static site can be read by anyone. With Metered's hard monthly cap, the worst case is that the TURN relay pauses until next month — built-in relay fallback still works and you cannot get billed.

## Other limits to know

* **Public MQTT relays** are shared community brokers. PlayTogether connects to three simultaneously so one outage doesn't break rooms, though heavy public load can occasionally raise relay latency.
* **8 players max per room.** The host uploads to everyone, so a weak host uplink limits the room.
* **Testing on one computer:** add `?net=local` to the URL to connect tabs of the same browser via `BroadcastChannel` without using the internet.

## Code map

* `src/platform/net/transport.ts`: swappable `Transport` interface.
* `src/platform/net/onlineTransport.ts`: encrypted MQTT relay + WebRTC DataChannel transport with reliable/unreliable streams and automatic failover.
* `src/platform/net/wire.ts`: minimal MQTT 3.1.1-over-WebSocket client (`MqttWire`) and parser.
* `src/platform/net/steadyTimer.ts`: Web Worker interval timer that does not pause in hidden tabs.
* `src/platform/net/broadcastTransport.ts`: same-browser tabs (`?net=local`).
* `src/platform/net/memoryTransport.ts`: solo play and automated tests.
* `src/platform/net/session.ts`: room lifecycle, lobby sync, chat, host migration, reconnect, and split-host merging.
* `src/games/racing/net/protocol.ts`: Turbo Trails binary input & snapshot codec.
* `src/games/duel/net/protocol.ts`, `src/games/duel/net/sync.ts`: Crownbreakers' packets, and how host and guest stay together (prediction, events told exactly once, decisions that wait for the host). Tested over simulated bad lines in `tests/duel-online.test.ts`, which also runs whole rooms with people coming and going (`tests/duel/peers.ts`).

To swap to another transport (e.g. your own WebSocket server), implement `Transport` and return it from `makeTransport()` in `src/platform/app.ts`.

## Phones as controllers

A screen can pair up to four phones (`src/platform/pads`). It opens a second room, `PAD<code>`, over the same kind of connection as the games (Wi-Fi server, online or tabs), and shows a QR code to `pad.html`, a small page without any game in it.

- The phone sends its whole state on the `bin` channel: buttons held, sticks, and how often each button has been pressed. A lost message costs nothing, and a tap that fell into a gap is still seen.
- `virtual.ts` adds each phone to `navigator.getGamepads()` (numbers 16 and up), so games and menus need no code for it.
- The screen tells the phones which buttons to show: OK and Back in menus, and in a game what `GameModule.phonePad` returns. Places are in thumb units from the bottom right corner (`pads/wire.ts`), inside the arc a resting thumb covers; `tests/pads.test.ts` checks that no button is out of reach or stands alone.
- On a television, `/tv` on the Wi-Fi server goes straight to the pairing code.
