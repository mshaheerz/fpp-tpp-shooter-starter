import loadJolt from 'jolt-physics'

/** The engine itself. Only there after `init()`. */
export let J: typeof loadJolt

export async function init(): Promise<void> {
  J ??= await loadJolt()
}

export interface Vec { x: number; y: number; z: number }
export interface Quat extends Vec { w: number }

export const NO_TURN: Quat = { x: 0, y: 0, z: 0, w: 1 }

/** What bumps into what. */
export const LAYER = {
  map: 0,
  /** The same triangles seen from behind: Jolt lets bodies through the back of a triangle. */
  mapBack: 1,
  body: 2,
  /** Hit by rays only. */
  ghost: 3,
  /** Not a body: what the wheels of cars and what rays look for. */
  wheel: 4,
  query: 5,
} as const
export const LAYER_COUNT = 6

const MEETS: [number, number][] = [
  [LAYER.body, LAYER.map], [LAYER.body, LAYER.mapBack], [LAYER.body, LAYER.body],
  [LAYER.wheel, LAYER.map], [LAYER.wheel, LAYER.mapBack], [LAYER.wheel, LAYER.body],
  [LAYER.query, LAYER.map], [LAYER.query, LAYER.body], [LAYER.query, LAYER.ghost],
]

/** Room for the largest maps. */
const MAX_BODIES = 8192
const MAX_BODY_PAIRS = 16384
const MAX_CONTACTS = 8192

export function createSystem(gravity: Vec) {
  const pairs = new J.ObjectLayerPairFilterTable(LAYER_COUNT)
  for (const [a, b] of MEETS) pairs.EnableCollision(a, b)
  const still = new J.BroadPhaseLayer(0)
  const moving = new J.BroadPhaseLayer(1)
  const phases = new J.BroadPhaseLayerInterfaceTable(LAYER_COUNT, 2)
  for (let layer = 0; layer < LAYER_COUNT; layer++) {
    phases.MapObjectToBroadPhaseLayer(layer, layer === LAYER.map || layer === LAYER.mapBack ? still : moving)
  }
  const settings = new J.JoltSettings()
  settings.mMaxBodies = MAX_BODIES
  settings.mMaxBodyPairs = MAX_BODY_PAIRS
  settings.mMaxContactConstraints = MAX_CONTACTS
  settings.mObjectLayerPairFilter = pairs
  settings.mBroadPhaseLayerInterface = phases
  settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(phases, 2, pairs, LAYER_COUNT)
  const jolt = new J.JoltInterface(settings)
  J.destroy(settings)
  const down = new J.Vec3(gravity.x, gravity.y, gravity.z)
  jolt.GetPhysicsSystem().SetGravity(down)
  J.destroy(down)
  return { jolt, pairs }
}
