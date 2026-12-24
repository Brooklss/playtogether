# Adding a racing map

A map is **one JSON file** in `src/games/racing/maps/`. Everything you see is
generated from that file when the race loads: road, terrain, scenery, sky,
fog, item boxes and ramps. There are no 3D model files to make. Each map loads
on demand, so new maps don't slow down the first page load.

## Steps

1. Copy `src/games/racing/maps/test.json` to e.g. `my-map.json`.
2. Change `"id"` (e.g. `"my-map"`), `"name"` and `"description"`.
3. Add one line to the `MAPS` list in `src/games/racing/maps/index.ts`:

   ```ts
   { id: 'my-map', name: 'My Map', description: 'Short blurb.', thumb: 'linear-gradient(160deg,#9cf,#36c)', load: () => json(import('./my-map.json')) },
   ```

   It then appears in the lobby's Track list and in the map vote. Optionally add a `720×450` preview image at `public/racing/maps/my-map.webp` (otherwise the card falls back to `thumb`).
4. Run `npm test`. The tests build every map and check that the road doesn't
   cross itself, that scenery never blocks the road, and that bots can finish
   a lap.

## The important fields

### `track.points`: the road

A closed loop of points `[x, z, height]` in metres, listed in driving order.
The last point connects back to the first. The road is a smooth curve through
the points.

* Space points roughly 100–400 m apart.
* Keep corners gentle (a radius above about 30 m) so karts can drift around
  them.
* `height` is the road's elevation. Change it gradually, by at most 1 m of
  height per 8 m of road.
* `track.width` is the road width (16–22 m works well).
* A loop of 3–4 km makes a big map. The Practice Ring is about 1.5 km.

Tip: sketch the loop on squared paper, with 1 square = 50 m.

### Things placed along the lap

These use a **fraction of the lap**: `0` is the start line, `0.5` is half way.

* `jumps`: `{ "at": 0.36, "length": 24, "height": 2.6 }`, a ramp whose lip is at 36 %.
* `ramps`: `{ "at": 0.1, "side": -5, "width": 6.4, "length": 17, "height": 2.7 }`, a stunt ramp
  standing on the road. `at` is where its lip is, `side` how far right of the centre line it stands
  (metres). Add `"roll": true` for a twisted ramp that always barrel-rolls the car: the side nearest the middle of the road sinks. Leave about 80 m of
  straight road after it, and room to drive past.
* `boostPads`: `[0.08, 0.62]`.
* `itemRows`: `[0.18, 0.5, 0.82]` (4 item boxes across the road at each spot).
* `barriers`: `[[0.27, 0.33]]`, guard rails on both sides between 27 % and 33 %.
* `lamps` (optional): `{ "every": 70, "offset": 2.2 }`, alternating street lamps along the road.
* `cones` (optional): `true` places knockable traffic cones on the outside of corners.
* `frontage` (optional): rows of road-facing buildings along the main loop (see `coastal.json` and `neon.json`).
* `avenues` (optional): `[{ "kind": "cherry", "every": 12, "offset": 4.4, "gaps": 0.2 }]`, trees or
  rocks in rows along both sides, `offset` metres from the road edge. `ranges` limits them to parts of the lap.
* `gates` (optional): `[0.05, 0.5]`, wooden torii gates standing over the road.
* `tyres` (optional): `true` puts tyre walls on the outside of tight corners.
* `arches` (optional): `{ "every": 70, "colors": ["#ff3d9a", "#22d3ee"] }`,
  glowing neon arches over the road every 70 m, colours taking turns. They
  also leave a coloured "wet road" reflection on the asphalt.

### `shortcuts` (optional)

Extra road pieces: `{ "width": 12, "points": [[x, z, y], ...] }`. The first and
last points should sit on the main road. Their `y` is a height offset from the
main road. Look at `coastal.json` for an example.

### `world`: the land

* `size`: half the width of the world square (e.g. `1600` makes a 3.2 km square).
* `terrain.kind`: `hills`, `canyon` (terraced red-rock walls) or `mountains`
  (sharp ridges).
* `terrain.amplitude`, `scale`, `base`, `walls`: hill height, feature size,
  base height, and how high the land rises away from the road.
* `terrain.tilt`: e.g. `[0, -0.02]` slopes the land towards the sea.
* `water`: sea level. Ground below it becomes water.
* `lava`: `true` turns the water into molten rock.
* `volcano`: `[x, z, radius, height]`, a cone with a glowing crater and lava streams. Keep it well away from the road.

### `scenery`: trees, rocks, buildings…

Each rule scatters one kind of object:

```json
{ "kind": "pine", "density": 4, "minRoadDist": 10, "scale": [0.8, 1.5], "collide": true }
```

Available kinds: `pine`, `snowPine`, `palm`, `broadleaf`, `cactus`, `deadTree`,
`rock`, `boulder`, `mesa`, `iceRock`, `building`, `tower`, `house`, `lamp`,
`crate`, `cone`, `snowman`, `skyscraper`, `neonSign`, `cherry`, `pagoda`,
`basalt`, `grandstand`, `floodlight`, `tyres`.

On night maps, `building`, `tower` and `skyscraper` get lit windows and neon
roof lines, `lamp` bulbs glow, and `neonSign` shows a glowing sign (use
`faceRoad` so it faces the drivers).

* `density`: how many per hectare (100 m × 100 m).
* `minRoadDist` / `maxRoadDist`: how close to or far from the road edge.
* `minHeight` / `maxHeight`: only at certain altitudes.
* `collide`: karts bump into it.
* `faceRoad`: turn it to face the road (good for buildings).

Placement is random but the same for every player, based on `"seed"`.

### `sky` and `colors`

Colours for the sky gradient, fog, sun and the ground bands from low to high.
For snowy peaks, set `peakHeight` and `peak`. `weather` can be `snow`, `dust`,
`petals`, `ash`, `rain` or `none`. `music` picks a built-in music style: `neon`, `coastal`, `canyon`,
`snow`, `sakura`, `ember`, `circuit`, `test` or `menu`. `theme` picks the light and the ground: `blossom`,
`volcano` and `circuit` have their own (`airFor` in `view/atmosphere.ts`).

More sky options:

* `sky.clouds`: cloud cover from `0` (clear) to `1` (overcast). Default `0.35`.
* `sky.night: true`: stars, glowing windows and signs, wet reflective roads and
  a strong neon glow under every car.
* `sky.wet: true`: puddles and reflections on the road by day.
* `sky.retroSun: true`: a big striped synthwave sun on the horizon, in the
  direction the light comes from (`sunDir`).

More colour options (great for night maps):

* `colors.neon`: `["#ff3d9a", "#22d3ee"]`, glowing strips along the left and
  right road edges (and on top of guard rails).
* `colors.grid`: `"#ff2fd0"`, a glowing synthwave grid on the ground.

`neon.json` (Neon Bay) uses all of these. `sakura.json`, `ember.json` and
`circuit.json` show the gates, avenues, lava, volcano, tyre walls and rain.

## Using real 3D models (optional)

Turbo Trails already loads its compact car meshes from `public/racing/cars/`. To add extra CC0/CC-BY models (Kenney, Quaternius, Poly Haven):

1. Put compact `.glb` files in `public/models/` (or process them through a build script like `scripts/build-racing-cars.mjs`).
2. Load them with `ctx.assets.gltf('models/thing.glb')`.

The loader understands Draco, Meshopt and KTX2 compression. Credit the source in `CREDITS.md`.
