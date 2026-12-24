# Adding a Rootlight level

A level is a list of **rooms**, and every room is a drawing made of letters. The
pictures, the light, the sounds and the checkpoints come by themselves. The
rooms live in `src/games/rootlight/levels/` (`m1.ts` to `m4.ts`, one file per
mission).

## Steps

1. Copy a level in one of the mission files and give it a new `id` (`'2-4'`) and `name`.
2. Draw its rooms (below). Four rooms per level is the rule in this game; a test counts them.
3. Write a recipe for each room in `solve` and let the computer play it:

   ```powershell
   node scripts/rootlight-solve.mjs 2-4
   ```

   One room only, without saving: `node scripts/rootlight-solve.mjs 2-4 3`.
   What each hero can reach alone: `node scripts/rootlight-solve.mjs 2-4 3 reach`.
4. Run `npm test`. The saved key presses are played again and must reach the end.
   After a change to the rules in `sim/`, solve **all** levels again (no argument).

## The drawing

Every row must be equally long. Leave rock around the room, and at least three
free tiles above the heroes' heads. `[` is the way in on the left edge and `|`
the gate on the right edge; both stand on the floor.

| Letter | Meaning |
|---|---|
| `#` | Rock. Burr can climb it |
| `=` | Metal. Nobody can climb it |
| `-` | Branch: jump up through it, press down + jump to drop |
| `%` | Bark: arrows stick in it and become steps |
| `^ v > <` | Thorns pointing up, down, right, left |
| `H` | Ivy to climb |
| `~` | Water. Burr swims, Filo does not |
| `*` | Glowseed (one per room) |
| `o` | Ring for Burr's vine |
| `0`-`9` | A place for the recipe; empty in the game |
| `.` | Air |
| other letters | Things, described in `ents` |

The same letter several times next to each other makes one bigger thing (a tall
door, a long lift). A letter that is only in `say` is a place where someone speaks.

## Things (`ents`)

All kinds and their settings are in `EntDef` in `sim/defs.ts`. They talk to each
other through **signals**: a plate has `sig: 'p'`, a door has `when: 'p'`.
Signals can be combined: `'a&b'`, `'a|b'`, `'!a'`.

| Who | Things |
|---|---|
| Burr | `bud` (ladder, bridge, bloom, nerve; two at a time), `target` (arrows only), `rope` that holds a `crate` |
| Filo | `coil` (leaves his spark there), `cable` to ride, `arc` to dash through, `thicket` to cut |
| Both | `torch` (burning arrow or lit sword), `foe`, `plate`, `lever`, `door`, `lift`, `fan`, `crate`, `crumble`, `latch` |
| Danger | `husk`, `tide`, `arc`, `warden`; `dark: true` puts the whole room under the Hush |

Creatures: `blot` (jumps), `wisp` (flies, best with the bow), `shell` (shield in
front: one hero keeps it busy, the other hits from behind), `spit` (throws ink
that the sword sends back). A `door` with `when: 'f'` opens when all creatures
with `sig: 'f'` are gone. With `when` a creature rises only later.

## Recipes (`solve`)

| Word | Meaning |
|---|---|
| `B1`, `F@k` | Burr goes to digit 1, Filo goes to letter k (the way is searched) |
| `Be`, `Bs`, `Bj` | Power key, skill key, jump |
| `BR20` | Hold keys (`L R U D J S E`) for 20 frames |
| `B:R` … `B:` | Keep holding while the next steps run, then let go |
| `BxRU` | A full arrow to the upper right |
| `FcR`, `FxU`, `FhR` | Three cuts, one cut upwards, the wave of light |
| `K`, `Kab` | Fight until all creatures (or a and b) are gone |
| `w30`, `P3`, `G` | Wait 30 frames, wait for phase 3 of the Warden, both through the gate |

A room is only good if **neither hero can finish it alone**. Look at it with
`reach` before you write the recipe.

## Looking at it

`tests/rootlight/replay.ts` plays recorded solutions in the real game, for
pictures and for measuring; the comment at its top says how.

## The one strict rule

Both players' computers run the whole game and only exchange key presses. Code
in `sim/` must therefore give exactly the same result everywhere: only
`+ - * /`, `Math.sqrt/abs/min/max/floor/round`, no `Math.sin`, no
`Math.random`, no clock. Everything that changes must be in the `sync`
functions, otherwise the two games drift apart.
