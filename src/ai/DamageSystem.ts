import { Vector3 } from 'three'

/** Members of a team can't hurt each other. The player is on `blue`, bots are on
 *  `red`; when everyone fights for themselves, each bot is a team of its own. */
export type Team = string

/** The attacker of those who stay outside the safe zone. */
export const ZONE_TEAM = 'zone'

/**
 * Anything that can be shot and can die: the player and every enemy implement
 * this. The DamageSystem only needs these members, so both the human Player and
 * the AI Enemy can be registered the same way.
 */
export interface Combatant {
  readonly id: string
  team: Team
  hp: number
  maxHp: number
  alive: boolean
  /** World position used for hit FX / kill feed. */
  getPosition(out: Vector3): Vector3
  /** Middle of the body when standing. */
  readonly position: Vector3
  readonly velocity: Vector3
  /** From `position` to the top of the head (m); less when crouching. */
  readonly bodyTop: number
  /** Where leaning out takes the head, seen from above. */
  readonly headShift?: Vector3
  /** Middle of the head, for those whose head can be hit on its own. */
  headPosition?(out: Vector3): Vector3 | null
  /** Shown in the kill feed. */
  readonly name: string
  /** A person, here or on another computer. */
  readonly isHuman?: boolean
  /** Apply `amount` damage from `fromTeam`. `source` is who caused it. Returns true if this hit killed it.
   *  Implementations should clamp hp at 0 and flip `alive` + fire their own
   *  death reaction. */
  takeDamage(amount: number, fromTeam: Team, source?: Combatant): boolean
}

export interface DamageEvent {
  target: Combatant
  amount: number
  fromTeam: Team
  source?: Combatant
  killed: boolean
  headshot?: boolean
  /** Hit by a car instead of a bullet. */
  byVehicle?: boolean
}

/** A hit this computer saw, for the one that keeps everyone's health to deal with. */
export type DamageClaim = Pick<DamageEvent, 'target' | 'amount' | 'source' | 'headshot' | 'byVehicle'>

/** A bullet that passes this close (m) to the middle of the head hits it. */
const HEAD_RADIUS = 0.17
const HEADSHOT_FACTOR = 2.5
const _head = new Vector3()
const _toHead = new Vector3()

/**
 * Central router from a physics collider handle to the Combatant that owns it,
 * mirroring `Scene.reactiveByCollider` for destructible props. A weapon hit in
 * `main.ts` first asks the DamageSystem; if the handle belongs to a combatant
 * the hit is consumed here (and props are skipped), otherwise it falls through
 * to the existing prop-reaction path.
 *
 *   - Friendly fire is off by default (bots can't kill each other, you can't be
 *     hit by your own ray — though the ray already excludes the player body).
 *   - `onDamage` lets the HUD/match react (hit markers, kill feed, win checks).
 */
export class DamageSystem {
  private byCollider = new Map<number, Combatant>()
  private combatants = new Set<Combatant>()
  friendlyFire = false
  onDamage?: (e: DamageEvent) => void
  /** While true nobody can be hurt, e.g. before an online round begins. */
  isPaused = false
  /** Set in an online match run by another computer: hits go here instead of hurting anyone. */
  claim: ((claim: DamageClaim) => void) | null = null
  /** Set while this computer runs an online match, to tell the others. */
  tell: ((e: DamageEvent) => void) | null = null

  /** Let everyone know what was done to someone. */
  report(event: DamageEvent) {
    this.onDamage?.(event)
    this.tell?.(event)
  }

  register(combatant: Combatant) {
    this.combatants.add(combatant)
  }

  unregister(combatant: Combatant) {
    this.combatants.delete(combatant)
    for (const [h, c] of this.byCollider) if (c === combatant) this.byCollider.delete(h)
  }

  /** Associate a physics collider handle with a combatant (its capsule). */
  registerCollider(handle: number, combatant: Combatant) {
    this.byCollider.set(handle, combatant)
  }

  unregisterCollider(handle: number) {
    this.byCollider.delete(handle)
  }

  /** True if the handle belongs to a living combatant (so callers can decide
   *  whether the shot was "absorbed" by a body vs the world). */
  isCombatant(handle: number): boolean {
    const c = this.byCollider.get(handle)
    return !!c && c.alive
  }

  /**
   * Apply a hit identified by collider handle. Returns true if the handle
   * mapped to a combatant (whether or not damage was dealt — e.g. friendly
   * fire is ignored but still "absorbed" by the body so it doesn't punch
   * through to a prop behind it). With `bullet`, hits to the head hurt more.
   */
  applyHitByCollider(handle: number, amount: number, fromTeam: Team, source?: Combatant, bullet?: { point: Vector3; direction: Vector3 }): boolean {
    const target = this.byCollider.get(handle)
    if (!target) return false
    if (!target.alive || this.isPaused) return true
    if (!this.friendlyFire && target.team === fromTeam) return true
    const headshot = !!bullet && this.passesHead(target, bullet.point, bullet.direction)
    if (headshot) amount = Math.round(amount * HEADSHOT_FACTOR)
    if (this.claim) {
      this.claim({ target, amount, source, headshot })
      return true
    }
    const killed = target.takeDamage(amount, fromTeam, source)
    this.report({ target, amount, fromTeam, source, killed, headshot })
    return true
  }

  /** Whether a bullet that enters a body at `point` goes on through the head. */
  private passesHead(target: Combatant, point: Vector3, direction: Vector3): boolean {
    if (!target.headPosition?.(_head)) return false
    _toHead.subVectors(_head, point)
    const along = _toHead.dot(direction)
    return _toHead.addScaledVector(direction, -along).length() < HEAD_RADIUS
  }

  /**
   * An explosion caused by `source`: it hurts everyone, `source` included, by
   * what `damageTo` returns for them.
   */
  applyBlast(damageTo: (target: Combatant) => number, source: Combatant) {
    // The computer that runs the match sees the same explosion.
    if (this.claim || this.isPaused) return
    for (const target of [...this.combatants]) {
      if (!target.alive) continue
      const amount = Math.round(damageTo(target))
      if (amount <= 0) continue
      // Nobody is their own attacker, so their screen shouldn't point at one.
      const attacker = target === source ? undefined : source
      const killed = target.takeDamage(amount, source.team, attacker)
      this.report({ target, amount, fromTeam: source.team, source: attacker, killed })
    }
  }

  /** Direct damage (used by enemies, which already know the target). */
  applyDamage(target: Combatant, amount: number, fromTeam: Team, source?: Combatant, weapon: 'gun' | 'vehicle' = 'gun'): boolean {
    if (!target.alive || this.isPaused) return false
    if (!this.friendlyFire && target.team === fromTeam) return false
    const byVehicle = weapon === 'vehicle'
    if (this.claim) {
      this.claim({ target, amount, source, byVehicle })
      return false
    }
    const killed = target.takeDamage(amount, fromTeam, source)
    this.report({ target, amount, fromTeam, source, killed, byVehicle })
    return killed
  }

  /** A hit seen on another computer. */
  hurt({ target, amount, fromTeam, source, headshot, byVehicle }: Omit<DamageEvent, 'killed'>) {
    if (!target.alive || this.isPaused || target.team === fromTeam) return
    const killed = target.takeDamage(amount, fromTeam, source)
    this.report({ target, amount, fromTeam, source, killed, headshot, byVehicle })
  }

  /** Living combatants on a team — used by the match to detect a wipe. */
  aliveOnTeam(team: Team): number {
    let n = 0
    for (const c of this.combatants) if (c.team === team && c.alive) n++
    return n
  }

  clear() {
    this.byCollider.clear()
    this.combatants.clear()
  }
}
