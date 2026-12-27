import { Vector3, type Object3D } from 'three'
import type { CameraRig } from '../Camera'
import { RELEASE_TIME, THROW_TIME } from '../character/knifeClips'
import { TAP_TIME } from '../common/HeldButton'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import { settings } from '../settings'
import type { WeaponLogicSystem } from './WeaponLogicSystem'
import { ALL_THROWABLES, createThrowableModel, THROWABLES, type ThrowableId } from './throwables'
import type { ThrowPath } from './Thrown'

/** Speed (m/s) of a throw, how much of that goes up, and the share of the player's own speed added. */
const SPEED = 17
const LIFT = 3.2
const OWN_SPEED = 0.6
/** Where it leaves the hand, seen from the eye (m): right, up and ahead. */
const HAND = [0.22, 0, 0.3]
/** The key that puts it away again, for the touch controls. */
export const CANCEL_KEY = 'CancelThrow'

const _from = new Vector3()
const _velocity = new Vector3()
const _forward = new Vector3()
const _offset = new Vector3()

export interface ThrowingDeps {
  input: InputManager
  cam: CameraRig
  physics: PhysicsSystem
  player: Player
  logic: WeaponLogicSystem
  path: ThrowPath
  /** The hand that holds it. */
  getHand: () => Object3D
  /** It is taken in the hand, the pin is pulled, and it leaves the hand, `left` seconds before its time is up. */
  onReady: () => void
  onPull: () => void
  onThrow: (id: ThrowableId, from: Vector3, velocity: Vector3, left: number) => void
}

/**
 * Holding a key pulls the pin and shows where a grenade would go; letting go
 * throws it. After a tap it stays in the hand, and holding the key or the
 * trigger goes on from there.
 */
export class Throwing {
  /** What the player holds ready. */
  ready: ThrowableId | null = null
  /** The throw that is going on. */
  private thrown: { id: ThrowableId; age: number; hasLeft: boolean } | null = null
  /** What is held down to throw it on letting go, and for how long (s). */
  private held: { by: 'key' | 'trigger'; time: number } | null = null
  private isPulled = false
  /** Seconds until it blows up, once the countdown runs. */
  private left: number | null = null
  private wasFiring = false
  private readonly models = new Map<ThrowableId, Object3D>()

  constructor(private deps: ThrowingDeps) {
    for (const id of ALL_THROWABLES) this.models.set(id, createThrowableModel(id))
  }

  /** The hands have no room for the gun. */
  get isBusy(): boolean {
    return this.ready !== null || this.thrown !== null
  }

  /** The countdown in the hand (s), and how long all of it is. */
  get countdown(): { left: number; of: number } | null {
    const id = this.ready ?? this.thrown?.id
    return this.left === null || !id || this.thrown?.hasLeft ? null : { left: this.left, of: THROWABLES[id].heldFuse! }
  }

  /** Call every frame while the player has their hands free, before the weapon's logic. */
  update(dt: number) {
    const { input, logic } = this.deps
    const isFirePressed = input.lmb && !this.wasFiring
    this.wasFiring = input.lmb
    if (this.thrown) this.goOn(this.thrown, dt)
    else if (this.ready) {
      if (input.wasPressed('Mouse2') || input.wasPressed(CANCEL_KEY) || input.muted) this.cancel()
      else this.hold(this.ready, isFirePressed, dt)
    } else this.take()
    if (this.left !== null) this.count(dt)
    logic.throwPose = this.ready || this.thrown ? 'throw_hold' : null
    this.showInHand()
  }

  /** Show the way it would go, once the view is where it will be drawn from. */
  showPath() {
    const { path, player } = this.deps
    if (!this.ready) return path.hide()
    this.aim()
    path.show(_from, _velocity, player.body)
  }

  cancel() {
    this.ready = this.thrown = this.held = this.left = null
    this.isPulled = false
    this.deps.logic.throwPose = null
    this.showInHand()
    this.deps.path.hide()
  }

  /** Take one that is chosen into the hand. */
  private take() {
    const { input, logic } = this.deps
    const id = ALL_THROWABLES.find((other) => input.wasPressed(THROWABLES[other].key))
    if (!id || logic.throwables[id] <= 0) return
    logic.interrupt()
    this.ready = id
    this.held = { by: 'key', time: 0 }
    this.deps.onReady()
  }

  private hold(id: ThrowableId, isFirePressed: boolean, dt: number) {
    const { input } = this.deps
    const { key } = THROWABLES[id]
    if (!this.held) {
      const other = ALL_THROWABLES.find((one) => one !== id && input.wasPressed(THROWABLES[one].key))
      if (other) return this.take()
      const by = isFirePressed ? 'trigger' : input.wasPressed(key) ? 'key' : null
      if (!by) return
      this.held = { by, time: 0 }
      this.pull(id)
    }
    this.held.time += dt
    const isDown = this.held.by === 'trigger' ? input.lmb : input.isDown(key)
    if (isDown && this.held.time >= TAP_TIME) this.pull(id)
    if (isDown && !(this.held.by === 'key' && isFirePressed)) return
    if (this.isPulled || isDown) this.begin(id)
    // It was only a tap.
    else this.held = null
  }

  private pull(id: ThrowableId) {
    if (this.isPulled) return
    this.isPulled = true
    this.deps.onPull()
    const { heldFuse } = THROWABLES[id]
    if (heldFuse && settings.grenadeCountdown === 'holding') this.left = heldFuse
  }

  private count(dt: number) {
    this.left! -= dt
    const id = this.ready ?? this.thrown?.id
    if (this.left! > 0 || !id) return
    // Held for too long.
    this.aim()
    _velocity.set(0, 0, 0)
    this.left = 0
    this.letGo(id)
    this.cancel()
  }

  private letGo(id: ThrowableId) {
    this.deps.logic.throwables[id]--
    this.deps.onThrow(id, _from.clone(), _velocity.clone(), this.left ?? THROWABLES[id].fuse)
    this.left = null
  }

  private begin(id: ThrowableId) {
    this.ready = this.held = null
    this.isPulled = false
    this.thrown = { id, age: 0, hasLeft: false }
    this.deps.logic.act('throw', 1)
  }

  private goOn(thrown: NonNullable<Throwing['thrown']>, dt: number) {
    thrown.age += dt
    if (!thrown.hasLeft && thrown.age >= RELEASE_TIME) {
      thrown.hasLeft = true
      this.aim()
      this.letGo(thrown.id)
    }
    if (thrown.age >= THROW_TIME) this.thrown = null
  }

  private aim() {
    const { cam, player, physics } = this.deps
    cam.getForward(_forward)
    const { yaw } = cam
    const [right, up, ahead] = HAND
    _from.copy(player.eyePosition)
    _offset.set(Math.cos(yaw) * right - Math.sin(yaw) * ahead, up, -Math.sin(yaw) * right - Math.cos(yaw) * ahead)
    // Not through a wall right in front of the player.
    const reach = _offset.length()
    const free = physics.spherecast(_from, _offset.divideScalar(reach), 0.08, reach, player.body)
    _from.addScaledVector(_offset, Math.max(0, free - 0.03))
    _velocity.copy(_forward).multiplyScalar(SPEED).addScaledVector(player.velocity, OWN_SPEED)
    _velocity.y += LIFT
  }

  private showInHand() {
    const held = this.ready ?? (this.thrown && !this.thrown.hasLeft ? this.thrown.id : null)
    const hand = this.deps.getHand()
    for (const [id, model] of this.models) {
      if (id !== held) {
        model.removeFromParent()
        continue
      }
      if (model.parent !== hand) {
        hand.add(model)
        // The hand's bone may be scaled; the grenade keeps its size.
        const scale = hand.getWorldScale(_offset).x || 1
        model.scale.setScalar(1 / scale)
        model.position.set(0, 0.085, 0.045).divideScalar(scale)
        model.rotation.set(0, 0, -1.2)
      }
    }
  }
}
