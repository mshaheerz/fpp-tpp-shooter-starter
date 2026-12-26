import type RAPIER from '@dimforge/rapier3d-compat'
import { lerp } from '../common/math'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import { CROUCH_HALF_HEIGHT_SCALE, CROUCH_TRANSITION_SPEED, PRONE_HALF_HEIGHT } from './movementConstants'

export interface PlayerCrouchCtx {
  body: RAPIER.RigidBody
  physics: PhysicsSystem
  standingHalfHeight: number
  radius: number
  currentHalfHeight: number
  readonly currentRadius: number
  /** From the middle of the capsule to the ground. */
  readonly capsuleBottomOffset: number
  crouching: boolean
  crouchT: number
  readonly slide: { active: boolean }
  readonly prone: { active: boolean; share: number }
  applyCapsuleSize(): void
}

/** Whether nothing above is in the way of standing up. */
export function hasHeadroom(ctx: PlayerCrouchCtx, t: { x: number; y: number; z: number }): boolean {
  const standHalf = ctx.standingHalfHeight + ctx.radius
  return !ctx.physics.raycast(
    { x: t.x, y: t.y + ctx.currentHalfHeight + ctx.radius * 0.5, z: t.z },
    { x: 0, y: 1, z: 0 },
    (standHalf - ctx.currentHalfHeight - ctx.radius * 0.5) + 0.05,
    ctx.body,
  )
}

/** Work out the height of the capsule. `feet` is how far the ground was below its middle, before this step changed the radius. */
export function updateCrouch(
  ctx: PlayerCrouchCtx,
  input: InputManager,
  t: { x: number; y: number; z: number },
  dt: number,
  feet: number,
) {
  const wantsCrouch = input.isDown('ControlLeft') || input.isDown('ControlRight') || input.isDown('KeyC') || ctx.slide.active
    // Getting up goes through the crouch.
    || ctx.prone.active || ctx.prone.share > 0.2

  if (wantsCrouch) {
    ctx.crouching = true
  } else if (ctx.crouching) {
    if (hasHeadroom(ctx, t)) ctx.crouching = false
  }

  const target = ctx.crouching ? 1 : 0
  const prevT = ctx.crouchT
  ctx.crouchT += (target - ctx.crouchT) * Math.min(1, CROUCH_TRANSITION_SPEED * dt)
  if (Math.abs(ctx.crouchT - target) < 0.001) ctx.crouchT = target

  const crouchedHalf = ctx.standingHalfHeight * CROUCH_HALF_HEIGHT_SCALE
  const upright = ctx.standingHalfHeight + (crouchedHalf - ctx.standingHalfHeight) * ctx.crouchT
  const newHalf = lerp(upright, PRONE_HALF_HEIGHT, ctx.prone.share)

  if (Math.abs(newHalf + ctx.currentRadius - feet) > 1e-4 || prevT !== ctx.crouchT) {
    ctx.currentHalfHeight = newHalf
    const delta = feet - ctx.capsuleBottomOffset
    ctx.applyCapsuleSize()
    if (delta !== 0) {
      const nt = ctx.body.translation()
      ctx.body.setTranslation({ x: nt.x, y: nt.y - delta, z: nt.z }, true)
    }
  }
}
