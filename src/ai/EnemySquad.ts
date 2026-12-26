import { Vector3 } from 'three'
import type { Player } from '../Player'
import type { Combatant, DamageSystem } from './DamageSystem'
import type { Enemy, EnemyContext, EnemyEvents } from './Enemy'
import type { NavGrid } from './NavGrid'
import { CALL_OUT_RANGE, GUNSHOT_RANGE, NEAR_MISS, distXZ } from './enemyConstants'

export interface EnemySquadDeps {
  player: Player
  damage: DamageSystem
  events: EnemyEvents
  /** Whose view decides how much detail is worth it: the player's, or that of whom they watch. */
  getViewpoint: () => Vector3
}

/** How many of those who hear a shot go and look; the others get ready behind cover. */
const SCOUTS = 2

const _closest = new Vector3()

/** What a game mode can add to how its enemies move. */
export type SquadGuide = Pick<EnemyContext, 'destination' | 'refuge'>

/**
 * The enemies of one session: runs them, passes alerts between them, and hands
 * out who goes around the target while others keep it busy.
 *
 * With `everyoneForThemselves` they are each other's foes too.
 */
export class EnemySquad {
  readonly members: Enemy[] = []

  constructor(
    private deps: EnemySquadDeps,
    private options: {
      everyoneForThemselves?: boolean
      guide?: SquadGuide
      /** Everyone they fight besides each other; only the player if left out. */
      foes?: () => readonly Combatant[]
    } = {},
  ) {}

  add(enemy: Enemy) {
    const { onDeath } = enemy
    enemy.onDeath = (dead) => {
      onDeath?.(dead)
      this.deps.events.onDeath(dead)
    }
    this.members.push(enemy)
  }

  /** Step every enemy. While `active` is false they stand still. */
  update(dt: number, nav: NavGrid, active: boolean) {
    const viewer = this.deps.getViewpoint()
    const context = this.makeContext(nav)
    for (const enemy of this.members) {
      if (!active) {
        enemy.standDown(dt)
      } else if (enemy.alive) {
        enemy.think({ ...context, ...this.actionsOf(enemy) }, dt)
        for (const other of this.members) if (other !== enemy) enemy.keepApart(other)
      }
      enemy.update(dt, viewer)
    }
  }

  /** Step those that `follow` an enemy on another computer. */
  updateFollowers(dt: number) {
    const viewer = this.deps.getViewpoint()
    for (const enemy of this.members) {
      enemy.update(dt, viewer)
      if (enemy.takesStep(dt)) this.deps.events.onStep(enemy.position, Math.hypot(enemy.velocity.x, enemy.velocity.z))
    }
  }

  private makeContext(nav: NavGrid): Omit<EnemyContext, 'dealDamage' | 'events'> {
    const { everyoneForThemselves, guide } = this.options
    const foes = this.options.foes?.() ?? [this.deps.player]
    return {
      ...guide,
      nav,
      foes: everyoneForThemselves ? [...foes, ...this.members] : foes,
      callOut: (caller, target) => {
        for (const enemy of this.matesOf(caller)) {
          if (distXZ(enemy.position, caller.position) <= CALL_OUT_RANGE) enemy.investigate(target.position)
        }
      },
      takenSpots: (enemy) => this.matesOf(enemy).flatMap(({ cover }) => (cover ? [cover.position] : [])),
      mayFlank: (enemy) => {
        const fighters = this.fightersWith(enemy)
        return fighters.length >= 2 && fighters.filter(({ tactic }) => tactic === 'flank').length < Math.floor(fighters.length / 2)
      },
      mayAdvance: (enemy) => !this.fightersWith(enemy).some((mate) => mate !== enemy && mate.tactic === 'open'),
    }
  }

  /** What `enemy` does to others. */
  private actionsOf(enemy: Enemy): Pick<EnemyContext, 'dealDamage' | 'events'> {
    const { damage, events } = this.deps
    return {
      dealDamage: (target, amount) => damage.applyDamage(target, amount, enemy.team, enemy),
      events: {
        ...events,
        onFire: (muzzle, dir, hit, target, shooter) => {
          events.onFire(muzzle, dir, hit, target, shooter)
          // A close miss makes others duck, like the player's shots do.
          if (!hit) this.members.find((other) => other === target)?.underFire(enemy)
        },
      },
    }
  }

  private matesOf(enemy: Enemy): Enemy[] {
    return this.members.filter((other) => other !== enemy && other.alive && other.team === enemy.team)
  }

  /** `enemy` and its teammates fighting the same target. */
  private fightersWith(enemy: Enemy): Enemy[] {
    return this.members.filter(({ alive, aiState, target, team }) =>
      alive && aiState === 'combat' && target === enemy.target && team === enemy.team)
  }

  /**
   * `shooter` (the player if left out) fired from `from` along `direction`, and the bullet flew
   * `length` metres. Those it passes close by duck; others in earshot react.
   */
  hearGunshot(from: Vector3, direction: Vector3, length: number, shooter: Combatant = this.deps.player) {
    const hearing: Enemy[] = []
    for (const enemy of this.members) {
      if (!enemy.alive || enemy.team === shooter.team) continue
      const along = Math.min(length, Math.max(0, _closest.subVectors(enemy.position, from).dot(direction)))
      const passed = _closest.copy(from).addScaledVector(direction, along).distanceTo(enemy.position)
      if (passed < NEAR_MISS) enemy.underFire(shooter)
      else if (distXZ(enemy.position, shooter.position) <= GUNSHOT_RANGE) hearing.push(enemy)
    }
    if (this.options.everyoneForThemselves) {
      for (const enemy of hearing) enemy.investigate(shooter.position)
      return
    }
    hearing.sort((a, b) => distXZ(a.position, shooter.position) - distXZ(b.position, shooter.position))
    const isScout = (enemy: Enemy) => enemy.aiState === 'search'
    let scouts = this.members.filter((enemy) => enemy.alive && enemy.team !== shooter.team && isScout(enemy)).length
    for (const enemy of hearing) {
      if (enemy.aiState === 'combat') continue
      if (isScout(enemy) || scouts < SCOUTS) {
        if (!isScout(enemy)) scouts++
        enemy.investigate(shooter.position)
      } else {
        enemy.guardAgainst(shooter)
      }
    }
  }

  remove(enemy: Enemy) {
    const index = this.members.indexOf(enemy)
    if (index < 0) return
    this.members.splice(index, 1)
    this.deps.damage.unregister(enemy)
    enemy.dispose()
  }

  interpolate(alpha: number) {
    const viewer = this.deps.getViewpoint()
    for (const enemy of this.members) enemy.interpolate(alpha, viewer)
  }

  clear() {
    for (const enemy of this.members) {
      this.deps.damage.unregister(enemy)
      enemy.dispose()
    }
    this.members.length = 0
  }
}
