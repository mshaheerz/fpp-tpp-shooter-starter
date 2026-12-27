import type { MapLayout, PropSpawn } from '../layoutTypes'
import { trackPath } from '../raceTrack'
import { contains, footprintOf, type BoundsOf, type Footprint } from './geometry'
import { isClimbable, isRoadTile } from '../../studio/catalog'
import { propName } from './steps'
import { polesOf } from '../../soft/supports'

export interface Problem {
  text: string
  /** The parts of the layout it is about: the objects of the layout themselves. */
  about: object[]
}

const SAFE_SPAWN_DISTANCE = 10
/** Lower things can be walked over. */
const STEP_HEIGHT = 0.6
const PERSON_HEIGHT = 1.5
/** Soft things move on every step. */
const MOST_SOFT = 40

const at = ({ x, z }: { x: number; z: number }) => `(${Number(x.toFixed(1))}, ${Number(z.toFixed(1))})`

/** Look for mistakes that would show up in the game. */
export function findLayoutProblems(layout: MapLayout, boundsOf: BoundsOf, playArea: number): Problem[] {
  const { playerSpawn: player, enemies = [], waypoints = [], props = [] } = layout
  const problems: Problem[] = []
  const report = (text: string, ...about: object[]) => problems.push({ text, about })

  /** Everything that a rope can be tied to. */
  const holders: Footprint[] = []
  const solids: { prop: PropSpawn; name: string; footprint: Footprint }[] = []
  for (const prop of props) {
    const bounds = boundsOf(prop.asset)
    if (bounds) holders.push(footprintOf(prop, bounds))
    if (bounds && isClimbable(prop.asset)) continue
    if (bounds) solids.push({ prop, name: propName(prop.asset), footprint: footprintOf(prop, bounds) })
    else report(`The model of ${propName(prop.asset)} could not be loaded.`, prop)
  }

  if (!player) report('There is no player spawn, so the player starts in the middle of the map.')
  if (!enemies.length) report('There are no enemies, so free roam is empty.')

  const people = [
    ...(player ? [{ name: 'The player spawn', spot: player }] : []),
    ...enemies.map((spot) => ({ name: 'An enemy', spot })),
    ...waypoints.flatMap(({ id, points }) => points.map((spot) => ({ name: `A point of route ${id}`, spot }))),
  ]
  for (const { name, spot } of people) {
    if (Math.max(Math.abs(spot.x), Math.abs(spot.z)) > playArea) {
      report(`${name} at ${at(spot)} is more than ${playArea} m from the centre, where nobody can walk.`, spot)
    }
    const feet = spot.y ?? 0
    const block = solids.find(({ footprint }) =>
      footprint.top > feet + STEP_HEIGHT && footprint.bottom < feet + PERSON_HEIGHT && contains(footprint, spot.x, spot.z))
    if (block) report(`${name} at ${at(spot)} is inside ${block.name}.`, spot)
  }
  for (const enemy of enemies) {
    const { patrolId } = enemy
    if (patrolId && !waypoints.some(({ id }) => id === patrolId)) report(`The enemy at ${at(enemy)} follows route ${patrolId}, which doesn't exist.`, enemy)
    const distance = player ? Math.hypot(enemy.x - player.x, enemy.z - player.z) : Infinity
    if (distance < SAFE_SPAWN_DISTANCE) report(`The enemy at ${at(enemy)} starts only ${distance.toFixed(1)} m from the player.`, enemy)
  }
  for (const { id, points } of waypoints) {
    if (points.length < 2) report(`Route ${id} has a single point.`, ...points)
    if (!enemies.some(({ patrolId }) => patrolId === id)) report(`No enemy follows route ${id}.`, ...points)
  }

  for (const thing of layout.soft ?? []) {
    const lies = thing.kind === 'bag' || thing.kind === 'tyre' || thing.kind === 'ball'
    const feet = (thing.y ?? 0) + 0.1
    if (thing.kind === 'rope' || thing.kind === 'swing' || thing.kind === 'punchbag') {
      const top = thing.y ?? 0
      const holder = holders.some((footprint) => footprint.top > top - 0.1 && footprint.bottom < top + 0.35 && contains(footprint, thing.x, thing.z))
      if (!holder) report(`A ${thing.kind} at ${at(thing)} hangs from nothing: no object is just above ${top} m there.`, thing)
    }
    for (const spot of lies ? [thing] : polesOf(thing)) {
      const block = solids.find(({ prop, footprint }) => !isRoadTile(prop.asset) && footprint.top > feet && footprint.bottom < feet + 0.2 && contains(footprint, spot.x, spot.z))
      if (block) report(`A ${lies ? thing.kind : `pole of a ${thing.kind}`} at ${at(spot)} is inside ${block.name}.`, thing)
    }
  }
  if ((layout.soft?.length ?? 0) > MOST_SOFT) report(`There are ${layout.soft!.length} soft things. More than ${MOST_SOFT} slow the game down.`)

  if (layout.raceTrack) {
    const path = trackPath(layout.raceTrack)
    for (const { prop, name, footprint } of solids) {
      if (footprint.bottom < 3 && footprint.top > 0.3 && path.points.some(({ x, z }) => contains(footprint, x, z, path.width / 2))) {
        report(`${name} at ${at(footprint)} stands on the race track.`, prop)
      }
    }
  }
  reportOverlaps(solids, report)
  return problems
}

/** Props whose middle is inside another prop. Ends may touch, as in walls and fences. */
function reportOverlaps(solids: { prop: PropSpawn; name: string; footprint: Footprint }[], report: (text: string, ...about: object[]) => void) {
  // Only compare neighbours; large maps have thousands of props.
  const CELL = 8
  const cells = new Map<string, number[]>()
  solids.forEach(({ footprint: { x, z } }, index) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`
    const cell = cells.get(key)
    if (cell) cell.push(index)
    else cells.set(key, [index])
  })
  // Roads count as flat even when they have a barrier or a kerb.
  const flat = solids.map(({ prop, footprint: { top, bottom } }) => isRoadTile(prop.asset) || top - bottom < STEP_HEIGHT)
  const reported = new Set<number>()
  solids.forEach(({ prop, name, footprint }, index) => {
    const reach = Math.hypot(footprint.halfX, footprint.halfZ)
    const isFlat = flat[index]
    for (let cx = Math.floor((footprint.x - reach) / CELL); cx <= Math.floor((footprint.x + reach) / CELL); cx++) {
      for (let cz = Math.floor((footprint.z - reach) / CELL); cz <= Math.floor((footprint.z + reach) / CELL); cz++) {
        for (const otherIndex of cells.get(`${cx},${cz}`) ?? []) {
          const other = solids[otherIndex]
          if (otherIndex === index || reported.has(otherIndex)) continue
          const overlap = Math.min(footprint.top, other.footprint.top) - Math.max(footprint.bottom, other.footprint.bottom)
          const isOtherFlat = flat[otherIndex]
          const isSamePlace = prop.asset === other.prop.asset && Math.hypot(footprint.x - other.footprint.x, footprint.z - other.footprint.z) < 0.1
          // Things stand on roads and floors.
          if (isFlat !== isOtherFlat || (isFlat && !isSamePlace) || (!isFlat && overlap < 0.3)) continue
          if (!isSamePlace && !contains(footprint, other.footprint.x, other.footprint.z, -0.05)) continue
          reported.add(otherIndex)
          reported.add(index)
          report(isSamePlace
            ? `Two copies of ${name} are in the same place, ${at(other.footprint)}.`
            : `${other.name} at ${at(other.footprint)} is inside ${name}.`, other.prop)
        }
      }
    }
  })
}
