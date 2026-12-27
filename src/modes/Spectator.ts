import type { Vector3 } from 'three'
import type { Combatant } from '../ai/DamageSystem'
import type { Enemy } from '../ai/Enemy'
import { distXZ } from '../ai/enemyConstants'
import type { CameraRig } from '../Camera'
import type { InputManager } from '../InputManager'
import { RemotePlayer } from '../net/RemotePlayer'
import type { Player } from '../Player'
import type { Garage } from '../vehicle/Garage'

/** Someone the player can look at after dying: a bot, or a person on another computer. */
export type Fighter = Enemy | RemotePlayer

/** Seconds after dying before the view goes to someone else by itself. */
const WATCH_AFTER = 4
/** Seconds after dying before a click does it, so that the last shots of a fight don't. */
const CLICK_AFTER = 1
/** Seconds the view stays on someone who died. */
const LINGER = 2
const DISTANCE = { onFoot: 3.4, driving: 8 }

/** Whom the player watches, and how to show them. */
export interface Watched {
  name: string
  position: Vector3
  yaw: number
  distance: number
  body: Enemy['body']
  /** 0..1 */
  health: number
}

export interface SpectatorDeps {
  player: Player
  cam: CameraRig
  input: InputManager
  garage: Garage
  /** Everyone in the session but the player, dead or alive. */
  getOthers: () => readonly Fighter[]
  /** Whether the view goes to someone else without a click. */
  isAutomatic: () => boolean
}

/**
 * Lets the player watch those still alive after dying, and switch between them.
 * While teammates are left, only them: what the other team does would give them away.
 */
export class Spectator {
  private watching: Fighter | null = null
  private deadTime = 0
  private lingerTime = 0
  private readonly killers = new Map<Combatant, Combatant>()

  constructor(private deps: SpectatorDeps) {}

  /** Back to the player's own view. */
  reset() {
    this.watching = null
    this.deadTime = 0
    this.killers.clear()
  }

  /** Watch right away, for those who came too late to take part. */
  skipWait() {
    this.deadTime = WATCH_AFTER
  }

  noteKill(victim: Combatant, killer: Combatant | undefined) {
    if (killer) this.killers.set(victim, killer)
  }

  isWatching(someone: Combatant): boolean {
    return this.watching === someone
  }

  get watched(): Watched | null {
    const { watching } = this
    if (!watching) return null
    const { name, body } = watching
    const health = Math.max(0, watching.hp / watching.maxHp)
    if (!(watching instanceof RemotePlayer)) {
      return { name, body, health, position: watching.renderPosition, yaw: watching.facing, distance: DISTANCE.onFoot }
    }
    const { position, car } = watching
    const vehicle = car && this.deps.garage.find(car[0])
    return vehicle
      ? { name, health, position, body: vehicle.body, yaw: vehicle.cameraYaw, distance: Math.max(DISTANCE.driving, vehicle.kind.view.distance) }
      : { name, health, position, body, yaw: watching.yaw, distance: DISTANCE.onFoot }
  }

  /** Where the player looks from: their own place, or that of whom they watch. */
  get viewpoint(): Vector3 {
    return this.watched?.position ?? this.deps.player.renderPosition
  }

  /** Whether a click would show someone else. */
  get canSwitch(): boolean {
    return !this.deps.player.alive && this.deadTime >= CLICK_AFTER && this.choices().some((other) => other !== this.watching)
  }

  /** Call every frame, before anything asks where the player looks from. */
  update(dt: number) {
    const { player, input, isAutomatic } = this.deps
    if (player.alive) {
      this.watching = null
      this.deadTime = 0
      return
    }
    this.deadTime += dt
    this.dropMissing()
    if (this.deadTime >= CLICK_AFTER) {
      const next = input.wasPressed('Mouse0') || input.wasPressed('ArrowRight')
      const previous = input.wasPressed('Mouse2') || input.wasPressed('ArrowLeft')
      if (next || previous) {
        this.watch(this.watching ? this.neighbour(next ? 1 : -1) : this.bestChoice())
        return
      }
    }
    if (!this.watching) {
      if (this.deadTime >= WATCH_AFTER && isAutomatic()) this.watch(this.bestChoice())
      return
    }
    this.lingerTime = this.watching.alive ? 0 : this.lingerTime + dt
    if (this.lingerTime >= LINGER) this.watch(this.bestChoice())
  }

  /** Let go of someone who left, or whose round is over. */
  dropMissing() {
    if (this.watching && !this.deps.getOthers().includes(this.watching)) this.watching = null
  }

  private watch(someone: Fighter | null) {
    if (!someone || someone === this.watching) return
    this.watching = someone
    this.lingerTime = 0
    this.deps.cam.startWatching(this.watched!.yaw)
  }

  /** Those alive whom the player may watch. */
  private choices(): Fighter[] {
    const alive = this.deps.getOthers().filter((other) => other.alive)
    const mates = alive.filter(({ team }) => team === this.deps.player.team)
    return mates.length > 0 ? mates : alive
  }

  /** Whoever killed the last one seen, else another person, else the nearest. */
  private bestChoice(): Fighter | null {
    const choices = this.choices()
    const killer = this.killers.get(this.watching ?? this.deps.player)
    const from = this.viewpoint
    const rank = (other: Fighter) => (other === killer ? 0 : other instanceof RemotePlayer ? 1 : 2)
    return choices.sort((a, b) => rank(a) - rank(b) || distXZ(a.position, from) - distXZ(b.position, from))[0] ?? null
  }

  /** The next one in the list, which keeps its order when somebody dies. */
  private neighbour(step: 1 | -1): Fighter | null {
    const others = this.deps.getOthers()
    const choices = new Set(this.choices())
    const start = others.indexOf(this.watching!)
    for (let i = 1; i < others.length; i++) {
      const other = others[(start + i * step + i * others.length) % others.length]
      if (choices.has(other)) return other
    }
    return null
  }
}
