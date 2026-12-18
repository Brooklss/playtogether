# How multiplayer works (and its honest limits)

## The short version

* There is **no game server**. The players' browsers talk to each other
  directly over **WebRTC**, the same technology video-call websites use.
* To *find* each other, browsers post short encrypted "who's in room X?"
  messages on free public **Nostr relays** (handled by the
  [Trystero](https://github.com/dmotz/trystero) library). After that, game
  traffic flows directly between players.
* One player is the **host**: the room creator at first. The host's browser
  runs the real game. Everyone else sends button presses to the host and gets
  20 updates a second back.
* If the host leaves, the player who has been in the room longest becomes the
  new host automatically, and the race continues.

## Traffic

| What | How often | Size |
|---|---|---|
| Inputs, client → host | ~30 messages/s (2 inputs each) | ~11 bytes each |
| Snapshot, host → each client | 20/s | ~0.5–0.9 KB (8 karts + items) |
| Lobby/chat/votes | on change | small JSON |

A client downloads about **10–18 KB/s**. A full 8-player room costs the host
about **120 KB/s (~1 Mbit/s)** upload. Ordinary home internet handles that easily.

## Smoothness tricks

* **Client prediction:** your own kart reacts instantly on your screen. When the
  host's update arrives, your browser replays the inputs the host hasn't seen
  yet and blends away any small difference. Press **F3** to see the average
  correction; it's normally under half a metre.
* **Interpolation:** other karts are drawn about 110 ms in the past, between two
  real updates, so they move smoothly even when packets arrive unevenly.
* **Background tabs:** browsers stop drawing hidden tabs. If the host switches
  to another tab, a tiny background worker keeps the game running for everyone.

## Cheating

The host decides everything: positions, laps, items, hits. Clients only send
inputs, and the host clamps them (steering −1…1, one item use per press, and so
on), so a modified client can't teleport or give itself items. The host
*could* cheat, since it is just another browser. That's normal for free
peer-to-peer games among friends. Don't use this for competitive play with
strangers.

## When players can't connect (blocked peer-to-peer)

Most home networks work. Some don't: strict company or school networks, some
mobile carriers, and "symmetric NAT" routers. In those cases two players can
see each other in the matchmaking step but can't open a direct connection.

What the game does:

* It shows a clear message: "Couldn't connect directly to a player…".
* *Settings (⚙) → Network →* **Test my network** checks whether your network allows
  peer-to-peer (it looks for a public STUN address).

The fix is a **TURN relay server**, which forwards the traffic when a direct
connection is impossible. Free options (checked December 2026; limits change,
so look again before relying on them):

| Service | Free allowance | What happens if you go over |
|---|---|---|
| **Metered "Open Relay"** (recommended) | 20 GB/month, needs a free account | Hard cap: the relay stops working until next month. **No bill.** |
| Cloudflare Realtime TURN | 1,000 GB/month | Billed $0.05/GB beyond that, so it needs a payment method on file. Not "100 % free". |

How much is 20 GB? Only players who *need* the relay use it, at roughly
15 KB/s each: about 3.5 MB per player per 4-minute race. 20 GB is roughly
**5,000 relayed player-races a month**.

### Adding a TURN relay

1. Sign up free at https://www.metered.ca/tools/openrelay/ and create an app.
2. In its dashboard, copy the TURN **URL**, **username** and **credential**.
   Use the `turns:` / port 443 one if offered; it gets through the most
   firewalls.
3. Either:
   * **Per player:** paste them into *Settings (⚙) → Network → TURN fields*.
     They're stored only in that browser. Or:
   * **For everyone:** in your GitHub repository, go to *Settings → Secrets and
     variables → Actions → Variables* and add `VITE_TURN_URL`,
     `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`, then re-run the deploy.
     They get built into the site.

> ⚠️ Anything built into a public website can be read by anyone. Someone could
> copy the credentials and use up your 20 GB. With Metered's hard cap, the
> worst case is that the relay stops for the rest of the month. You can't get a
> bill.

## Other limits to know

* **Public Nostr relays** are run by volunteers. If several are down at once,
  finding players can take longer or fail ("Matchmaking relays are unreachable").
  Trying again usually works.
* **8 players max per room.** The host uploads to everyone, so a weak host
  connection limits the room.
* **Testing on one computer:** add `?net=local` to the address to connect tabs
  of the same browser without the internet.

## Code map

* `src/platform/net/transport.ts`: the swappable transport interface.
* `src/platform/net/trysteroTransport.ts`: WebRTC + Nostr (online).
* `src/platform/net/broadcastTransport.ts`: same-browser tabs (`?net=local`).
* `src/platform/net/memoryTransport.ts`: solo play and automated tests.
* `src/platform/net/session.ts`: room, lobby, chat, host migration, reconnect.
* `src/games/racing/net/protocol.ts`: the racing game's binary messages.

To switch to a different service (e.g. PeerJS or your own WebSocket server),
write one new class implementing `Transport` and return it from
`makeTransport()` in `src/platform/app.ts`.
