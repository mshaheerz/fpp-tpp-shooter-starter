#!/usr/bin/env node
/**
 * Generates the layouts for the maps built from Kenney props.
 *
 *   node scripts/generate-layouts.cjs           write public/assets/maps/*.layout.json
 *   node scripts/generate-layouts.cjs --check   only check them
 *
 * All positions are in metres and refer to the centre of the prop, whatever the
 * pivot of its model. Kenney models are toy-sized (a road tile is 1 unit wide),
 * so each kit has a scale that brings it to life size next to a 1.8 m character.
 *
 * The script reads the real model sizes and fails if solid props overlap.
 */
const fs = require('fs')
const path = require('path')

const ASSETS = path.join(__dirname, '..', 'public', 'assets')
const QUARTER = Math.PI / 2

const SCALE = { road: 8, house: 8, factory: 6, wall: 4, cover: 2.6, crate: 2.6, tank: 3.1, barrier: 11, target: 2.4 }
const ROAD_TILE = SCALE.road
/** Sinks road tiles so the asphalt sits just above the ground, with a low kerb. */
const ROAD_Y = -0.05

// ── Model sizes ─────────────────────────────────────────────────────────────

const boundsCache = new Map()

/** Bounds of a model at scale 1. Kenney nodes only use translation and scale. */
function modelBounds(asset) {
  if (boundsCache.has(asset)) return boundsCache.get(asset)
  const file = fs.readFileSync(path.join(ASSETS, 'kenney', asset))
  const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)))
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const visit = (index, offset, scale) => {
    const node = gltf.nodes[index]
    if (node.rotation || node.matrix) throw new Error(`${asset}: rotated nodes are not supported`)
    const at = offset.map((v, i) => v + (node.translation?.[i] ?? 0) * scale[i])
    const size = scale.map((v, i) => v * (node.scale?.[i] ?? 1))
    for (const { attributes } of node.mesh === undefined ? [] : gltf.meshes[node.mesh].primitives) {
      const box = gltf.accessors[attributes.POSITION]
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], at[i] + box.min[i] * size[i])
        max[i] = Math.max(max[i], at[i] + box.max[i] * size[i])
      }
    }
    for (const child of node.children ?? []) visit(child, at, size)
  }
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, [0, 0, 0], [1, 1, 1])
  const bounds = { min, max }
  boundsCache.set(asset, bounds)
  return bounds
}

// ── Layout builder ──────────────────────────────────────────────────────────

function createLayout(mapId, extras = {}) {
  const props = []
  const solids = []

  function add(kit, model, x, z, scale, { rotY = 0, y = 0, solid = true, reactive, hp } = {}) {
    const asset = `${kit}/Models/GLB format/${model}.glb`
    const { min, max } = modelBounds(asset)
    const cos = Math.cos(rotY)
    const sin = Math.sin(rotY)
    // Offset the pivot so the middle of the footprint lands on (x, z).
    const cx = ((min[0] + max[0]) / 2) * scale
    const cz = ((min[2] + max[2]) / 2) * scale
    const prop = {
      asset,
      x: round(x - (cx * cos + cz * sin)),
      y: round(y),
      z: round(z - (cz * cos - cx * sin)),
      rotY: round(rotY),
      scale: round(scale),
    }
    if (reactive) Object.assign(prop, { reactive, hp })
    props.push(prop)
    if (solid) {
      const half = [((max[0] - min[0]) / 2) * scale, ((max[2] - min[2]) / 2) * scale]
      solids.push({ name: `${model} (${x}, ${z})`, x, z, half, rotY })
    }
  }

  return {
    add,
    /** Straight tiles run along X at rotY 0. */
    road: (model, x, z, rotY = 0) => add('roads', model, x, z, SCALE.road, { rotY, y: ROAD_Y, solid: false }),
    house: (type, x, z, rotY) => add('suburban', `building-type-${type}`, x, z, SCALE.house, { rotY }),
    factory: (type, x, z, rotY = 0) => add('industrial', `building-${type}`, x, z, SCALE.factory, { rotY }),
    crate: (x, z, rotY = 0, model = 'crate') =>
      add('prototype', model, x, z, SCALE.crate, { rotY, reactive: 'crate', hp: 70 }),
    tank: (x, z, rotY = 0) => add('industrial', 'detail-tank', x, z, SCALE.tank, { rotY, reactive: 'barrel', hp: 120 }),
    /** Targets face along X at rotY 0. */
    target: (model, x, z, rotY = 0) =>
      add('prototype', `target-${model}`, x, z, SCALE.target, { rotY, reactive: 'target', hp: 40 }),
    /** Low wall, tall enough to crouch behind, running along Z at rotY 0. */
    cover: (x, z, rotY = 0) => add('prototype', 'wall-low', x, z, SCALE.cover, { rotY }),
    /** Closed square of walls, `half` metres from the centre (multiple of 4). */
    perimeter(half) {
      const step = SCALE.wall
      for (let at = -half + step / 2, i = 0; at < half; at += step, i++) {
        const model = i % 4 === 1 ? 'wall-window-small' : 'wall'
        add('prototype', model, at, -half, step, { rotY: QUARTER, solid: false })
        add('prototype', model, at, half, step, { rotY: QUARTER, solid: false })
        add('prototype', 'wall', -half, at, step, { solid: false })
        add('prototype', 'wall', half, at, step, { solid: false })
      }
    },
    solids,
    json: { version: 1, mapId, ...extras, props },
  }
}

function round(value) {
  return Math.round(value * 1000) / 1000
}

/** Names of solid props whose footprints overlap (separating axis test). */
function findOverlaps(solids) {
  const overlaps = []
  const axes = ({ rotY }) => [[Math.cos(rotY), -Math.sin(rotY)], [Math.sin(rotY), Math.cos(rotY)]]
  const reach = (solid, axis) =>
    axes(solid).reduce((sum, [x, z], i) => sum + Math.abs(x * axis[0] + z * axis[1]) * solid.half[i], 0)
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const [a, b] = [solids[i], solids[j]]
      const apart = [...axes(a), ...axes(b)].some(
        (axis) => Math.abs((b.x - a.x) * axis[0] + (b.z - a.z) * axis[1]) >= reach(a, axis) + reach(b, axis),
      )
      if (!apart) overlaps.push(`${a.name} overlaps ${b.name}`)
    }
  }
  return overlaps
}

// ── Shooting Range ──────────────────────────────────────────────────────────

function shootRange() {
  const map = createLayout('shootRange', {
    playerSpawn: { x: 27.5, y: 0.5, z: 23 },
    enemies: [
      { x: -20.5, y: 0.5, z: 4.5, rotY: 0 },
      { x: -25, y: 0.5, z: -13.5, rotY: 0 },
      { x: -23.5, y: 0.5, z: -1.5, rotY: 0 },
    ],
    waypoints: [
      { id: 7, points: [[-22.5, -1.5], [-15, -3.5], [-6, -3.5], [4, -9], [19, -4], [22, 4]].map(point) },
      { id: 9, points: [[25, 10.5], [24.5, 22.5]].map(point) },
    ],
  })

  // Cross road through the middle, out to the walls.
  map.road('road-crossroad', 0, 0)
  for (let at = ROAD_TILE; at <= 24; at += ROAD_TILE) {
    map.road('road-straight', at, 0)
    map.road('road-straight', -at, 0)
    map.road('road-straight', 0, at, QUARTER)
    map.road('road-straight', 0, -at, QUARTER)
  }
  map.perimeter(32)

  // Buildings in the corners keep the middle open.
  map.factory('a', -24, -26)
  map.factory('b', -9, -26)
  map.factory('c', -25, 22, QUARTER)
  map.house('b', 23, -25, 0)
  map.house('e', 9.5, -26, 0)
  map.house('c', 10, 26, Math.PI)
  map.house('a', -11, 26, Math.PI)

  // Firing lanes: benches on the east side, targets to the west and north.
  for (const z of [-14, -9, 9, 14]) {
    map.cover(16, z)
    map.target(z % 2 ? 'a-round' : 'b-square', -14, z)
  }
  map.target('b-round', 5.5, -18, QUARTER)
  map.target('a-square', -5.5, -18, QUARTER)

  for (const [x, z, rot] of [[7, 7, 0.2], [8.5, 7.5, -0.3], [-7, 8, 0.6], [-6.5, -8, 0.1], [8, -7, -0.4], [26, 14, 0.3]]) {
    map.crate(x, z, rot, x > 0 ? 'crate-color' : 'crate')
  }
  map.tank(-9, 6, 0.3)
  map.tank(10.5, -12, -0.2)
  map.tank(20, 9, 1.2)
  tree(map, 26, 6.5)
  tree(map, 20, 27, 'small')
  tree(map, -17, 13, 'small')
  return map
}

// ── Suburban Street ─────────────────────────────────────────────────────────

function suburbanStreet() {
  const map = createLayout('suburbanStreet', { playerSpawn: { x: -34, y: 0.5, z: 0 } })
  const HALF_LENGTH = 46
  const BACK_FENCE = 25

  for (let x = -32; x <= 32; x += ROAD_TILE) map.road('road-straight', x, 0)
  map.road('road-end-barrier', 40, 0, Math.PI)
  map.road('road-end-barrier', -40, 0)

  // One house per 15 m plot, front doors to the street.
  const north = ['a', 'c', 'e', 'g', 'i']
  const south = ['k', 'm', 'e', 'c', 'a']
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 15
    map.house(north[i], x, -14.5, 0)
    map.house(south[i], x, 14.5, Math.PI)
    for (const side of [-1, 1]) {
      map.add('suburban', 'driveway-short', x, side * 6, SCALE.road * 2, { y: ROAD_Y, solid: false })
      map.add('roads', 'light-curved', x + 7.5, side * 5, 7.5, { rotY: side < 0 ? Math.PI : 0 })
      tree(map, x + 7.5, side * 10, i % 2 ? 'small' : 'large')
    }
  }

  // Fence panels are 11.8 m long at this scale.
  const PANEL = 11.5
  for (let i = -3.5; i <= 3.5; i++) {
    for (const side of [-1, 1]) {
      map.add('suburban', 'fence-1x4', i * PANEL, side * BACK_FENCE, 7, { rotY: side < 0 ? 0 : Math.PI, solid: false })
    }
  }
  for (const at of [-19, -9.5, 0, 9.5, 19]) {
    for (const side of [-1, 1]) {
      map.add('suburban', 'fence-1x4', side * HALF_LENGTH, at, 7, { rotY: side < 0 ? QUARTER : -QUARTER, solid: false })
    }
  }

  // Cover along the road.
  for (const [x, z, rot] of [[-22, 1.5, 0.2], [-8, -1.8, -0.3], [6, 1.6, 0.1], [21, -1.5, -0.2]]) {
    map.add('roads', 'construction-barrier', x, z, SCALE.barrier, { rotY: rot })
    map.add('roads', 'construction-cone', x + 2, z + 0.6, 7)
  }
  for (const [x, z, rot] of [[-29, 2, 0.2], [-15, -2.4, 0.5], [0, -2.2, -0.3], [13, 2.3, 0.4], [29, 2.2, -0.1]]) {
    map.crate(x, z, rot, x < 0 ? 'crate' : 'crate-color')
  }
  map.tank(-22.5, -18, 0.2)
  map.tank(22.5, 13, 1.4)
  map.tank(0, 21.5, 0.4)
  map.target('a-round', 36, -2)
  map.target('b-square', 36, 2)
  map.target('b-round', -38, -2.5)
  return map
}

// ── Industrial Yard ─────────────────────────────────────────────────────────

function industrialYard() {
  const map = createLayout('industrialYard', { playerSpawn: { x: 0, y: 0.5, z: 22 } })
  map.perimeter(32)

  // Paved yard.
  for (let x = -12; x <= 12; x += ROAD_TILE) {
    for (let z = -12; z <= 12; z += ROAD_TILE) map.road('tile-low', x, z)
  }

  map.factory('l', -23, -24)
  map.factory('a', -25, -8, QUARTER)
  map.factory('h', -26, 6, QUARTER)
  map.factory('c', -23, 23, QUARTER)
  map.factory('r', 22, -25)
  map.factory('n', 27, -11, -QUARTER)
  map.factory('f', 25, 4, -QUARTER)
  map.factory('b', 23, 25, Math.PI)
  map.factory('p', 0, -27)

  map.add('industrial', 'chimney-large', -10, -26, 6)
  map.add('industrial', 'chimney-medium', 10, -26, 6)
  map.add('industrial', 'chimney-medium', -10, 27, 6)
  map.add('industrial', 'chimney-small', 12, 27, 6)

  // Ring of cover in the middle, with a gap on every side.
  for (const side of [-1, 1]) {
    for (const at of [-3, 3]) {
      map.cover(side * 7, at)
      map.cover(at, side * 7, QUARTER)
    }
  }
  const crates = [[-1, -1, 0.2], [0.6, 0.5, 0.7], [-12, -4, 0.4], [-12.5, -2.3, 0], [12, 3, 1.1], [12.2, 5, 0.2], [-4, 13, 0.3], [5, -13, 0.9]]
  crates.forEach(([x, z, rot], i) => map.crate(x, z, rot, i % 2 ? 'crate' : 'crate-color'))
  for (const [x, z, rot] of [[-13, 9, 0.6], [13, -8, 1.8], [-9, -13, 0.1], [9, 13, 0.4], [-16.5, 1, 1.5], [16, 10, 0.8]]) {
    map.tank(x, z, rot)
  }
  for (const [x, z, rot] of [[-5, -18, 0], [5, -18, 0], [-15, 15, 0.8], [15, 16, -0.8]]) {
    map.add('roads', 'construction-barrier', x, z, SCALE.barrier, { rotY: rot + QUARTER })
    map.add('roads', 'construction-cone', x + 2, z, 7)
  }
  map.add('roads', 'construction-light', -15.5, -14, 15)
  map.add('roads', 'construction-light', 16, -2, 15)

  map.target('b-square', 0, -20, QUARTER)
  map.target('a-round', -13, -18, QUARTER)
  map.target('b-round', 12, -18, QUARTER)
  map.target('a-square', 0, 30, QUARTER)
  return map
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function tree(map, x, z, size = 'large') {
  map.add('suburban', `tree-${size}`, x, z, size === 'large' ? 8 : 7)
}

function point([x, z]) {
  return { x, y: 0.5, z }
}

// ── Main ────────────────────────────────────────────────────────────────────

const checkOnly = process.argv.includes('--check')
for (const map of [shootRange(), suburbanStreet(), industrialYard()]) {
  const { json } = map
  const overlaps = findOverlaps(map.solids)
  for (const overlap of overlaps) console.error(`${json.mapId}: ${overlap}`)
  if (overlaps.length) process.exitCode = 1
  else if (!checkOnly) {
    fs.writeFileSync(path.join(ASSETS, 'maps', `${json.mapId}.layout.json`), JSON.stringify(json, null, 2) + '\n')
  }
  console.log(`${json.mapId}: ${json.props.length} props, ${overlaps.length} overlaps`)
}
