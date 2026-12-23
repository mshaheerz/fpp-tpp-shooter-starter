import type { Vector3 } from 'three'
import type { Player } from '../Player'
import type { DamageSystem } from './DamageSystem'
import type { Enemy, EnemyContext, EnemyEvents } from './Enemy'
import type { NavGrid } from './NavGrid'
import { CALL_OUT_RANGE, GUNSHOT_RANGE, distXZ } from './enemyConstants'

export interface EnemySquadDeps {
  player: Player
  damage: DamageSystem
  events: EnemyEvents
}

/** The enemies of one session: runs them and passes alerts between them. */
export class EnemySquad {
  readonly members: Enemy[] = []

  constructor(private deps: EnemySquadDeps) {}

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
    const { player, damage, events } = this.deps
    for (const enemy of this.members) {
      if (active) {
        const ctx: EnemyContext = {
          nav,
          target: player,
          targetPos: player.position,
          targetHalfHeight: player.capsuleBottomOffset,
          targetSpeed: Math.hypot(player.velocity.x, player.velocity.z),
          dealDamage: (amount) => damage.applyDamage(player, amount, enemy.team, enemy),
          events,
          callOut: (caller, seenAt) => this.alert(caller.position, CALL_OUT_RANGE, seenAt),
        }
        enemy.think(ctx, dt)
        for (const other of this.members) if (other !== enemy) enemy.keepApart(other)
      } else {
        enemy.standDown(dt)
      }
      enemy.update(dt, player.position)
    }
  }

  /** The player fired: enemies in earshot come to look. */
  hearGunshot(position: Vector3) {
    this.alert(position, GUNSHOT_RANGE, position)
  }

  interpolate(alpha: number) {
    for (const enemy of this.members) enemy.interpolate(alpha, this.deps.player.position)
  }

  clear() {
    for (const enemy of this.members) {
      this.deps.damage.unregister(enemy)
      enemy.dispose()
    }
    this.members.length = 0
  }

  private alert(from: Vector3, range: number, point: Vector3) {
    for (const enemy of this.members) {
      if (distXZ(enemy.position, from) <= range) enemy.investigate(point)
    }
  }
}
