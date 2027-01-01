import { CATALOG, defaultReactive, defaultScale } from '../../studio/catalog'
import type { BoundsOf } from './geometry'
import { propName } from './steps'

/** What an AI needs to know to write steps. Keep in line with `steps.ts`. */
const STEPS_GUIDE = `# Building maps for this shooter

You build a map by writing a JSON list of steps. They run in order and add to what is already on the map.

## Space
- Positions are [x, z] in metres. [0, 0] is the middle. +x is east, +z is south, so north is -z.
- A position is the middle of the object, whatever the model. Objects stand on the ground unless you give "y".
- "area" is two opposite corners: [x1, z1, x2, z2].
- "turn" is in degrees, counterclockwise seen from above. At 0 the front of buildings and characters faces south (+z).
- "face": [x, z] turns the front towards a point, so you rarely need "turn".
- Fence panels (fence-*) have short wings at the back, so a line of them needs about 3 m of room there.
- A character is 1.8 m tall and 0.7 m wide. Leave gaps of at least 1.5 m to walk through.

## Steps
- {"do": "clear"} removes all props, enemies, routes, soft things and the race track. Narrow it with "what" ("props", "enemies", "routes", "soft"), "prop" (one kind) or "area".
- {"do": "player", "at": [0, 30]} sets where the player starts.
- {"do": "place", "prop": "crate", "at": [5, 5]} places a prop. "at" can also be a list of points.
- {"do": "line", "prop": "wall", "from": [-20, 0], "to": [20, 0]} puts copies end to end, turned along the line. "gap" adds metres between them.
- {"do": "box", "prop": "wall", "area": [-30, -30, 30, 30], "open": ["south"], "opening": 8} is a line on all four sides, with an 8 m gap in the middle of the open sides.
- {"do": "scatter", "prop": ["tree-large", "tree-small"], "area": [-50, -50, 50, -30], "count": 20} spreads props at random where there is room. "spacing" is the free space around each (default 1). It keeps off roads unless you add "onRoads": true. Another "seed" gives another arrangement.
- {"do": "road", "points": [[-48, 0], [0, 0], [0, 48]]} lays 8 m wide road tiles along x or z, on multiples of 8. Roads that meet are joined.
- {"do": "track", "points": [[40, 0], [40, -60], [80, -60], [80, 40], [40, 40]], "width": 10, "cars": 4} lays one closed race track in smooth bends through the points, in driving order. The first point is the start line, and "cars" wait behind it. A second one replaces the first. Keep points of a bend at least 20 m apart. Cars and lap times are only there in a map for training.
- {"do": "park", "vehicle": "tank", "at": [60, 40], "face": [70, 40]} parks a vehicle beside the race track: suv, pickup, sports, van, sedan, race, truck, armoured or tank. It comes back when it blows up. Leave 5 m between two of them, and 7 m of length.
- {"do": "enemy", "at": [10, -20], "face": [0, 0], "patrol": [[10, -20], [20, -20]]} adds an enemy. With "patrol" it walks that loop; without, it wanders near its place.
- {"do": "soft", "kind": "flag", "at": [5, 5]} adds something that moves in the wind and gives way to people. Nobody can hide behind it or stand on it, so it is never cover. Use a few, at most 40 on a map. "clear" with "what": "soft" removes them. The kinds:
  - "flag": on a pole, "height" 5 m, "color" red or blue, and "net": a camouflage net over four poles, "height" 2.7 m, "size" [5, 4]. The poles are solid.
  - "pennants": a string of small flags between two poles, "length" 9 m apart and "height" 3.6 m. "washing": clothes on a line, "length" 5 m, "height" 2.05 m. Both run along x at turn 0. "windsock": on a pole, "height" 5 m. Their poles are solid too.
  - "rope", "swing" (a tyre on a rope) and "punchbag" (1 m long) hang from "y", which must be under something, such as 2.35 below a bridge-wood at that height. "length" is that of the rope.
  - "bag" (a sandbag, 0.6 x 0.4 x 0.2 m) and "tyre" (0.7 m wide, 0.2 m high) and "ball" (a football) lie on the ground or at "y", and can be kicked, shot and blown away. Stack them with "y".
- {"do": "enemies", "area": [-20, -50, 20, -35], "count": 6, "face": [0, 0]} adds several at random places in an area.

Settings for props (place, line, box, scatter): "y" height in metres, "size" (1 is life size), "onShot" ("nothing", "crate", "barrel", "target"), "health".
"turn" and "face" also work for place and scatter; "turn": "random" is the default for scatter.
Settings for enemies: "face", "turn", "health" (default 100), "territory" (how far it wanders, in metres).

## What makes a good map
- Start with the big things: edge, roads, buildings. Then the player, cover, details and enemies. Scattering keeps clear of what is already there.
- Close the play area with a "box" of walls or fences, so nobody walks off the map.
- Put cover (wall-low, crate, barriers) every 6 to 10 m along the ways people run. Avoid open views longer than about 40 m on small maps.
- Give every area at least two ways in. Put enemies in front of the player's way, at least 15 m from the start.
- Never put a spawn or a route point inside a building or a wall. Buildings are solid.
- Add height: ramps, stairs, platforms, containers and hills. Enemies use them too, if a ramp or stairs lead up.
- Platforms, containers, ramps and stairs are all 2.6 m high. The front (+z) of ramps and stairs is the low end. Put the high end against a platform: at turn 0, a platform-wood at [0, 0] takes a ramp-wood at [0, 4.6] or stairs-metal at [0, 3.95].
- For things on top, set "y": 2.6 on a platform, 5.2 on a second storey. A bridge-wood goes at "y": 2.6 with its ends on two containers, or at 2.35 between two platforms 8 m apart.
- Parkour: people walk along z. A plank-wood or beam-wood goes at "y": 0.88 with its ends on two trestle-wood 4 m apart, a ramp-beam-wood leads up to them, and a bridge-hanging-wood goes at 0.39 beside them, or at 1.99 between two platforms 8 m apart.
- Hills are 2.4, 5.5 and 3 m high (small, large, long) with a flat top of about a fifth of their width. Clear the place first, and give what stands on them a "y".

## Example
[
  {"do": "clear"},
  {"do": "box", "prop": "wall", "area": [-32, -32, 32, 32]},
  {"do": "road", "points": [[-24, 0], [24, 0]]},
  {"do": "place", "prop": "building-a", "at": [-14, -20], "face": [-14, 0]},
  {"do": "place", "prop": "building-type-e", "at": [12, -20], "face": [12, 0]},
  {"do": "line", "prop": "wall-low", "from": [-10, 12], "to": [10, 12], "gap": 4},
  {"do": "scatter", "prop": ["crate", "crate-color"], "area": [-20, 6, 20, 24], "count": 8},
  {"do": "player", "at": [0, 27]},
  {"do": "enemies", "area": [-24, -10, 24, -6], "count": 4, "face": [0, 27]}
]`

/** The props that can be placed, with their real sizes. */
export function listProps(boundsOf: BoundsOf, filter = ''): string {
  const wanted = filter.toLowerCase()
  const lines: string[] = []
  for (const [category, models] of Object.entries(CATALOG)) {
    const rows = models.flatMap(({ label, asset }) => {
      const name = propName(asset)
      if (![category, label, name].some((text) => text.toLowerCase().includes(wanted))) return []
      const bounds = boundsOf(asset)
      if (!bounds) return [`- ${name}: the model could not be read`]
      const scale = defaultScale(asset)
      const [width, height, depth] = [0, 1, 2].map((axis) => ((bounds.max[axis] - bounds.min[axis]) * scale).toFixed(1))
      const reactive = defaultReactive(asset)
      return [`- ${name}: ${width} x ${depth} m, ${height} m tall${reactive ? `, ${reactive === 'target' ? 'a target' : 'breaks'} when shot` : ''}`]
    })
    if (rows.length) lines.push(`${category}:`, ...rows)
  }
  return lines.length ? lines.join('\n') : `No props match "${filter}".`
}

export const writeGuide = (boundsOf: BoundsOf) =>
  `${STEPS_GUIDE}\n\n## Props\nSizes are along x, then z, at turn 0.\n${listProps(boundsOf)}\n`
