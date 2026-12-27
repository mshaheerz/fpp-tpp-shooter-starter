import { Group, InstancedMesh, Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import { VEHICLE_KINDS, type VehicleKind } from './kinds'
import { Bodywork } from './models/Bodywork'
import { makeCar } from './models/cars'
import { makeArmoured, makeTank, makeTruck, TRACK } from './models/heavy'
import { wheel } from './models/wheel'

/** What is seen of a vehicle. It stands on the ground at its own origin, facing +z. All of it is made here in code. */
export interface VehicleModel {
  object: Group
  /** Two for each axle from the front, left before right. They turn around x and steer around y. */
  wheels: Object3D[]
  /** Only tanks have these. */
  turret?: Object3D
  barrel?: Object3D
  tracks?: Tracks
}

const templates = new Map<string, () => VehicleModel>()

/** Build all of them ahead of time, one after the other so that the page stays responsive. */
export async function prepareVehicleModels() {
  for (const kind of VEHICLE_KINDS) {
    createVehicleModel(kind, 0)
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
}

/** Neighbours of the same kind get different colours. */
export function createVehicleModel(kind: VehicleKind, id: number): VehicleModel {
  const color = kind.colors[Math.floor(id) % kind.colors.length]
  const key = `${kind.model}|${color}`
  let make = templates.get(key)
  if (!make) templates.set(key, (make = kind.model === 'tank' ? tankMaker(kind) : carMaker(kind, color)))
  return make()
}

function carMaker(kind: VehicleKind, color: number): () => VehicleModel {
  const work = new Bodywork({ mud: { race: 0.15, sports: 0.25, sedan: 0.35 }[kind.model as string] ?? 0.65 })
  const style = kind.model === 'truck' ? makeTruck(work, kind, color)
    : kind.model === 'armoured' ? makeArmoured(work, kind, color)
    : makeCar(work, kind, color)!
  const body = work.build()
  const tyre = wheel(style)
  return () => {
    const object = new Group().add(body.clone(true))
    return { object, wheels: placeWheels(object, kind, tyre) }
  }
}

function placeWheels(object: Group, { axles, track, wheelRadius }: VehicleKind, template: Group): Object3D[] {
  return axles.flatMap((z) => [1, -1].map((side) => {
    const holder = new Group()
    holder.rotation.order = 'YXZ'
    holder.position.set(side * track, wheelRadius, z)
    const tyre = template.clone(true)
    if (side < 0) tyre.rotation.y = Math.PI
    holder.add(tyre)
    object.add(holder)
    return holder
  }))
}

function tankMaker(kind: VehicleKind): () => VehicleModel {
  const parts = makeTank(kind)
  const { turret: [turretY, turretZ], hinge: [hingeY, hingeZ] } = kind.cannon!
  return () => {
    const object = new Group().add(parts.hull.clone(true))
    const barrel = parts.barrel.clone(true)
    barrel.position.set(0, hingeY, hingeZ)
    const turret = parts.turret.clone(true).add(barrel)
    turret.position.set(0, turretY, turretZ)
    const wheels = placeWheels(object, kind, parts.roadWheel)
    const ends = [placeEnds(object, parts.sprocket, TRACK.sprocket), placeEnds(object, parts.idler, TRACK.idler)].flat()
    const tracks = new Tracks(parts.link, wheels, ends, kind.wheelRadius)
    object.add(turret, ...tracks.belts)
    return { object, wheels, turret, barrel, tracks }
  }
}

function placeEnds(object: Group, template: Group, { z, y }: { z: number; y: number }): Object3D[] {
  return [1, -1].map((side) => {
    const holder = new Group()
    holder.position.set(side * TRACK.middle, y, z)
    const end = template.clone(true)
    if (side < 0) end.rotation.y = Math.PI
    holder.add(end)
    object.add(holder)
    return holder
  })
}

const _matrix = new Matrix4()
const _place = new Vector3()
const _turn = new Quaternion()
const ONE = new Vector3(1, 1, 1)
const SIDEWAYS = new Vector3(1, 0, 0)
/** Half the thickness of a link, between the wheels and the ground. */
const THICK = 0.032

/** The two tracks of a tank: links that run around the wheels, wherever the ground pushes those. */
export class Tracks {
  readonly belts: InstancedMesh[]
  /** How far (m) each track has run. */
  private readonly run = [0, 0]
  private drawn = ''

  constructor(link: Group, private wheels: Object3D[], private ends: Object3D[], private radius: number) {
    const { geometry, material } = link.children[0] as Mesh
    this.belts = [0, 1].map(() => {
      const belt = new InstancedMesh(geometry, material, TRACK.links)
      belt.castShadow = belt.receiveShadow = true
      // Its bounds would be worked out again for every movement.
      belt.frustumCulled = false
      return belt
    })
    this.draw()
  }

  dispose() {
    for (const belt of this.belts) belt.dispose()
  }

  /** Move the left and the right track on by some metres. */
  advance(left: number, right: number) {
    this.run[0] += left
    this.run[1] += right
  }

  draw() {
    const state = [...this.run, ...this.wheels.map(({ position }) => position.y)].map((value) => value.toFixed(3)).join()
    if (state === this.drawn) return
    this.drawn = state
    this.belts.forEach((belt, side) => {
      this.drawBelt(belt, side)
      this.wheels.filter((_, i) => i % 2 === side).forEach((wheel) => { wheel.rotation.x = this.run[side] / this.radius })
      this.ends[side].rotation.x = this.run[side] / TRACK.sprocket.radius
      this.ends[2 + side].rotation.x = this.run[side] / TRACK.idler.radius
    })
  }

  /** The line that the links follow, seen from the side, from the top of the sprocket forward and around. */
  private path(side: number): Array<[z: number, y: number]> {
    const { sprocket, idler, top } = TRACK
    const points: Array<[number, number]> = []
    const arc = ({ z, y, radius }: typeof sprocket, from: number, to: number) => {
      for (let i = 0; i <= 8; i++) {
        const angle = from + ((to - from) * i) / 8
        points.push([z + Math.sin(angle) * (radius + THICK), y + Math.cos(angle) * (radius + THICK)])
      }
    }
    // Along the top it hangs a little between the rollers.
    for (let i = 1; i < 12; i++) {
      const share = i / 12
      points.push([sprocket.z + (idler.z - sprocket.z) * share, top + 0.03 - 0.022 * Math.sin(share * Math.PI * 3) ** 2])
    }
    arc(idler, 0.1, 2.35)
    for (let i = side; i < this.wheels.length; i += 2) {
      const { z, y } = this.wheels[i].position
      points.push([z + 0.09, y - this.radius - THICK], [z - 0.09, y - this.radius - THICK])
    }
    arc(sprocket, Math.PI * 2 - 2.35, Math.PI * 2 - 0.1)
    return points
  }

  private drawBelt(belt: InstancedMesh, side: number) {
    const points = this.path(side)
    points.push(points[0])
    const lengths = points.slice(1).map(([z, y], i) => Math.hypot(z - points[i][0], y - points[i][1]))
    const total = lengths.reduce((sum, length) => sum + length, 0)
    const gap = total / TRACK.links
    // On the ground the links stand still while the tank moves ahead, so along the top they run ahead.
    let at = ((this.run[side] % gap) + gap) % gap
    let piece = 0
    let passed = 0
    for (let i = 0; i < TRACK.links; i++, at += gap) {
      while (piece < lengths.length - 1 && at > passed + lengths[piece]) passed += lengths[piece++]
      const [[z0, y0], [z1, y1]] = [points[piece], points[piece + 1]]
      const share = (at - passed) / lengths[piece]
      _place.set((side === 0 ? 1 : -1) * TRACK.middle, y0 + (y1 - y0) * share, z0 + (z1 - z0) * share)
      // Its outer side faces away from the wheels.
      _turn.setFromAxisAngle(SIDEWAYS, Math.PI - Math.atan2(y1 - y0, z1 - z0))
      belt.setMatrixAt(i, _matrix.compose(_place, _turn, ONE))
    }
    belt.instanceMatrix.needsUpdate = true
  }
}
