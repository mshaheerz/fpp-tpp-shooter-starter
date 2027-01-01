import { Group, Object3D, Vector3, type Mesh } from 'three'
import { CharacterAnimator, type LocomotionState } from './CharacterAnimator'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadCharacterAssets } from './characterAssets'
import type { CharacterDefinition } from './characterRegistry'
import { findBoneByAnySuffix, findSpine, buildPlaceholderHumanoid, disposeSkeletons } from './rigHelpers'
import {
  AIRBORNE_ANIM_DELAY,
  FALL_POSE,
  HANG_LEAN,
  JUMP_LAND_TIME,
  JUMP_POSE_RATE,
  LEG_YAW_LERP_RATE,
  MAX_LEG_YAW,
  REACH_TIME,
  YAW_LERP_RATE,
} from './locomotionConstants'
import { bindStance, type WeaponStance } from './locomotionBindings'
import { pickGroundMove, type GroundMove } from './groundMove'
import { SpineAim } from './SpineAim'
import type { GunTarget } from '../weapon/FirstPersonGun'
import type { WeaponId } from '../weapon/WeaponData'
import { FirstPersonBody } from './firstPersonBody'
import { HandGrip } from './HandGrip'
import { LegIK } from './LegIK'
import { SLIDE_HIPS, SlidePose } from './SlidePose'
import { PronePose } from './PronePose'
import { ClimbPose } from './ClimbPose'
import { Ragdoll, type Fall } from './Ragdoll'
import { BodyWeight } from './BodyWeight'
import type { Lying } from '../player/prone'
import { RUNNING, type Climb } from '../player/climbMotion'
import type { PhysicsSystem } from '../PhysicsSystem'
import { clamp, smooth, wrapAngle } from '../common/math'
import { CROUCHED_TOP, JUMP_VELOCITY, LEDGE_SHIMMY_SPEED } from '../player/movementConstants'

// Three.js's GLTFLoader replaces ':' with '' in bone names by default, so the
// Mixamo bones come through as `mixamorigRightHand` / `mixamorigSpine1` etc.
// `findBoneByAnySuffix` accepts both forms.

/** How much of the body's lean the chest makes up for, to keep the gun on target. */
const CHEST_LEVELLING = 0.7
/** Leaning out: how far (m) the hips go to the side, and how far (radians) the back bends. */
const LEAN_HIPS = 0.18
const LEAN_BEND = 0.4
/** Walking, the feet stay on an edge; from the second speed (m/s) on they run past it. */
const EDGE_SPEEDS = [1.8, 3.2] as const

/** What the body does on top of moving. */
export interface BodyAction {
  /** 1 leans all the way out to the right, -1 to the left. */
  lean: number
  sliding: boolean
  /** How they lie on the ground, or null. */
  lying?: Lying | null
  /** Lying down, the hands hold the gun still instead of helping to crawl. */
  aiming?: boolean
}
const NO_ACTION: BodyAction = { lean: 0, sliding: false }

export interface LedgePose {
  mode: 'hanging' | 'climbing' | 'crossing'
  yaw: number
  /** 1 moves to the left, -1 to the right. */
  shimmy: -1 | 0 | 1
  /** Seconds into the climb clip, or into `climb`. */
  time: number
  /** What they get onto, over or through while `crossing`. */
  climb?: Climb
}

/**
 * Visual-only TPP character. Follows the physics capsule transform and applies
 * Mixamo animations via `CharacterAnimator`.
 *
 *   - `load(definition)` loads the configured base mesh + animation GLBs; the
 *     first clip in each animation file is registered under its logical name.
 *   - `update(...)` copies position, turns the body toward the camera's aim,
 *     picks a locomotion state, and steps the mixer.
 *   - `applySpineAim(pitch)` runs AFTER `mixer.update()`. It bends the spine to
 *     the camera pitch and twists it back from the legs, which turn toward the
 *     movement direction, so the rifle points at the crosshair.
 *
 * If no manifest is provided OR a load fails, a chunky placeholder humanoid is
 * built from primitives so the rest of the game still functions.
 */
export class ThirdPersonCharacter {
  /** Root group that gets added to the Three.js scene. */
  readonly object = new Group()
  /** Resolved attach point for weapon parenting. Always non-null after construction. */
  rightHand: Object3D
  /** Head bone, hidden in FPP so the camera doesn't render the inside of our own skull. */
  head: Object3D | null = null
  animator: CharacterAnimator
  /** Logical state, updated each frame from velocity. */
  locomotion: LocomotionState = 'idle'
  /** Last movement while grounded. Used to keep the upper-body stance during
   *  the airborne window (so the rifle hold doesn't snap to bind pose). */
  private lastMove: GroundMove = { state: 'idle', speed: 0, legYaw: 0 }
  private airTime = 0
  /** The jump being shown; see `CharacterAnimator.setJump` for `progress`. */
  private jump: { state: 'jump' | 'jumpRun'; progress: number } | null = null
  private wasClimbing = false
  private spineAim: SpineAim
  private legIK: LegIK
  private handGrip: HandGrip
  private firstPersonBody: FirstPersonBody | null = null
  /** Leaning, braking steps and landings on top of the clips. */
  readonly weight = new BodyWeight()
  private readonly slide = new SlidePose()
  private prone: PronePose
  private climb: ClimbPose
  private ragdoll: Ragdoll | null = null
  private soleY = 0
  /** The middle of the body, and the seconds since the last frame. */
  private readonly middle = new Vector3()
  private stepTime = 0
  private aimYaw = 0
  /** Share of leaning out of cover; see `BodyAction`. */
  private leanOut = 0
  /** The lean shown now (radians). */
  private lean = { forward: 0, right: 0 }

  /** Direction the upper body faces. */
  private yaw = 0
  /** How far the legs are turned from `yaw`. */
  private legYaw = 0
  /** Distance from the GLB's local origin DOWN to the lowest point (the feet).
   *  Equals `-bbox.min.y` after the model is loaded and uniformly scaled.
   *  Placeholder humanoid has its feet at local y=0 → 0. */
  private feetOffset = 0

  constructor(private readonly physics: PhysicsSystem) {
    // Build a placeholder humanoid by default. `load()` replaces it.
    const ph = buildPlaceholderHumanoid({ skin: 0xd9c39a, cloth: 0x556b2f, withSpine: true })
    this.object.add(ph.root)
    // Turn first, then lean, so hanging leans toward the wall.
    this.object.rotation.order = 'YXZ'
    this.rightHand = ph.rightHand
    this.spineAim = new SpineAim([ph.spine ?? null])
    this.legIK = new LegIK(ph.root)
    this.handGrip = new HandGrip(ph.root)
    this.prone = new PronePose(ph.root)
    this.climb = new ClimbPose(ph.root)
    this.animator = new CharacterAnimator(ph.root)
  }

  async load(definition: CharacterDefinition) {
    // Shared loader: rescales the Mixamo base to ~1.8 m, strips Hips drift, and
    // synthesizes the additive jump leg-tuck. The enemy CharacterPool uses the
    // exact same helper, so player and bots animate identically.
    const assets = await loadCharacterAssets(definition)
    const baseRoot = cloneSkeleton(assets.baseRoot)
    this.feetOffset = assets.feetOffset

    // Replace the placeholder or the previous soldier.
    this.endFall()
    disposeSkeletons(this.object)
    this.object.clear()
    this.object.add(baseRoot)
    const hand = findBoneByAnySuffix(baseRoot, ['RightHand', 'mixamorigRightHand'])
    if (hand) this.rightHand = hand
    this.spineAim = new SpineAim(findSpine(baseRoot))
    this.legIK = new LegIK(baseRoot)
    this.handGrip = new HandGrip(baseRoot)
    this.firstPersonBody = new FirstPersonBody(baseRoot)
    this.prone = new PronePose(baseRoot)
    this.climb = new ClimbPose(baseRoot)
    this.head = findBoneByAnySuffix(baseRoot, ['Head', 'mixamorigHead'])

    // Fresh animator bound to the new skinned mesh root; load the shared clips.
    this.animator = new CharacterAnimator(baseRoot)
    for (const [name, clip] of assets.clips) this.animator.addClip(name, clip)

    // Default to the rifle set; weapon swaps call useAnimationSet().
    this.useAnimationSet('rifle')
    this.animator.setLocomotion('idle')
  }

  /** Match the character's movement clips to the held weapon. */
  useAnimationSet(stance: WeaponStance) {
    bindStance(this.animator, stance)
  }

  update(
    playerPos: Vector3,
    velocity: Vector3,
    grounded: boolean,
    jumping: boolean,
    cameraYaw: number,
    dt: number,
    ledge?: LedgePose,
    capsuleBottom = 0.9,
    crouching = false,
    { lean, sliding, lying = null, aiming = false }: BodyAction = NO_ACTION,
  ) {
    // LEDGE OVERRIDE: when hanging or climbing, the standard yaw-from-velocity
    // and locomotion-from-velocity logic doesn't apply — we want the character
    // to face the wall and play a dedicated state. We still pin the mesh to
    // the capsule transform so the rest of the camera/anchor code keeps working.
    this.undoPose()
    if (ledge) {
      this.weight.reset()
      this.slide.reset()
      this.prone.reset()
      this.leanOut = 0
      this.lean = { forward: 0, right: 0 }
      this.object.rotation.z = 0
      // The spine isn't twisted here, so carry on from where the legs point.
      this.yaw = wrapAngle(this.yaw + this.legYaw)
      this.legYaw = 0
      this.object.position.set(
        playerPos.x,
        playerPos.y - capsuleBottom + this.feetOffset,
        playerPos.z,
      )
      // Slerp yaw toward the ledge facing instead of snapping — the snap
      // looks bad if the player grabbed at an angle. A higher rate than the
      // normal locomotion lerp so it locks in within a few frames.
      const LEDGE_YAW_RATE = 18
      const dyaw = wrapAngle(ledge.yaw - this.yaw)
      this.yaw += dyaw * Math.min(1, LEDGE_YAW_RATE * dt)
      this.object.rotation.y = this.yaw

      // Lean in while hanging so the hands reach the edge.
      const lean = ledge.mode === 'hanging' ? HANG_LEAN : 0
      this.object.rotation.x += (lean - this.object.rotation.x) * (1 - Math.exp(-LEDGE_YAW_RATE * dt))

      this.animator.releaseArms()
      const climbing = ledge.mode === 'climbing'
      if (climbing && !this.wasClimbing) this.animator.playOverlay('ledge_climb_up', false, 1, ledge.time)
      else if (!climbing) this.animator.cancelOverlay()
      this.wasClimbing = climbing

      // Under the climb clip goes the pose it ends in: standing on top.
      let next: LocomotionState = climbing ? 'idle' : 'ledge'
      if (ledge.shimmy !== 0) next = ledge.shimmy > 0 ? 'ledgeShimmyL' : 'ledgeShimmyR'
      this.locomotion = next
      this.jump = null
      this.airTime = 0
      // Someone who climbs at a run goes on running after it.
      const runs = ledge.climb && ledge.climb.speed > RUNNING
      this.lastMove = { state: runs ? 'run' : 'idle', speed: 0, legYaw: 0 }
      if (ledge.climb) next = this.lastMove.state
      this.animator.setLocomotion(next, ledge.shimmy !== 0 ? LEDGE_SHIMMY_SPEED : runs ? ledge.climb!.speed : null)
      this.animator.update(dt)
      if (ledge.climb) this.climb.apply(ledge.climb, ledge.time, playerPos, dt)
      else this.climb.reset()
      return
    }
    this.wasClimbing = false
    this.middle.copy(playerPos)
    this.stepTime = dt
    this.weight.update(playerPos, velocity, grounded, crouching, dt)

    // (rest of the normal-mode update follows)
    // Place the character so its feet sit at the capsule bottom.
    //   capsule bottom (world Y) = playerPos.y - 0.9
    //   mesh feet (world Y)      = object.y + bbox.min.y
    //                            = object.y - feetOffset            (since feetOffset = -bbox.min.y)
    //   solve: object.y = playerPos.y - 0.9 + feetOffset
    // For the placeholder humanoid (feet at local y=0) feetOffset is 0 — same formula.
    // `capsuleBottom` is the live center→feet distance; it shrinks while
    // crouching so the mesh feet stay planted as the capsule center lowers.
    this.object.position.set(
      playerPos.x,
      playerPos.y - capsuleBottom + this.feetOffset,
      playerPos.z,
    )

    // The upper body faces where the camera aims, so the gun stays on the
    // crosshair. Mixamo rigs face +Z and the camera looks down -Z, hence the
    // half turn.
    const delta = wrapAngle(cameraYaw + Math.PI - this.yaw)
    this.yaw += delta * (1 - Math.exp(-YAW_LERP_RATE * dt))

    let move = grounded ? pickGroundMove(velocity, this.yaw, this.lastMove.state, crouching) : this.lastMove
    // The legs crawl on their own.
    if (lying) move = { state: 'crouchIdle', speed: 0, legYaw: 0 }
    else if (sliding) move = slideMove(velocity, this.yaw)
    else if (grounded && this.weight.braking) move = { state: 'idle', speed: 0, legYaw: 0 }
    this.updateJump(playerPos, capsuleBottom, velocity, grounded, jumping, move, dt)
    this.lastMove = move
    this.locomotion = this.jump?.state ?? move.state

    // The whole model turns with the legs; `applySpineAim` twists the chest back.
    const legYaw = this.jump?.state === 'jump' ? 0 : move.legYaw
    this.legYaw += (legYaw - this.legYaw) * (1 - Math.exp(-LEG_YAW_LERP_RATE * dt))
    this.object.rotation.y = this.yaw + this.legYaw
    this.lean = this.weight.lean(this.object.rotation.y)
    this.slide.update(sliding, playerPos, this.object.rotation.y, dt)
    this.lean.forward -= this.slide.recline
    this.leanOut = lean
    // Straight after hanging on a ledge the lean toward the wall fades out.
    this.object.rotation.x += (this.lean.forward - this.object.rotation.x) * (1 - Math.exp(-3 * YAW_LERP_RATE * dt))
    this.object.rotation.z = this.lean.right

    if (this.jump) this.animator.setJump(this.jump.state, this.jump.progress)
    else this.animator.setLocomotion(move.state, move.speed)
    this.animator.update(dt)
    const soleY = playerPos.y - capsuleBottom
    this.prone.update(lying, playerPos, velocity, aiming, dt)
    this.soleY = soleY
    this.aimYaw = cameraYaw
    const hipShift = LEAN_HIPS * lean
    this.legIK.apply({
      physics: this.physics,
      soleY,
      planted: grounded && !this.jump,
      maxHeight: crouching ? CROUCHED_TOP : undefined,
      sink: this.weight.sink + this.slide.sink,
      minHips: this.slide.isShown ? SLIDE_HIPS : undefined,
      shift: { x: -Math.cos(this.yaw) * hipShift, z: Math.sin(this.yaw) * hipShift },
      aim: this.slide.isShown && !this.jump ? this.slide.aim : undefined,
      keepOn: lying || sliding ? 0 : 1 - smooth(Math.hypot(velocity.x, velocity.z), ...EDGE_SPEEDS),
      placeFeet: this.jump ? undefined
        : this.slide.isShown ? (ankles) => this.slide.placeFeet(ankles, soleY)
        : this.weight.placeFeet,
    }, dt)
  }

  /**
   * Step the jump pose from the real vertical speed, so take-off, peak and
   * touchdown match the physics however high the jump is. A fall without a jump
   * starts at the peak. On a long way down the legs hang and sway, and only
   * reach out when the ground is near.
   */
  private updateJump(
    position: Vector3, capsuleBottom: number, velocity: Vector3, grounded: boolean, jumping: boolean, move: GroundMove, dt: number,
  ) {
    this.airTime = grounded ? 0 : this.airTime + dt

    if (!grounded) {
      // Brief contact loss on steps and slopes shouldn't trigger the pose.
      if (!this.jump && (jumping || this.airTime > AIRBORNE_ANIM_DELAY)) {
        this.jump = { state: this.lastMove.state === 'run' ? 'jumpRun' : 'jump', progress: jumping ? 0 : 0.5 }
      }
      if (this.jump) {
        let target = clamp((JUMP_VELOCITY - velocity.y) / (2 * JUMP_VELOCITY), 0, 1)
        if (target > FALL_POSE && !this.nearGround(position, capsuleBottom, velocity)) {
          target = FALL_POSE + 0.06 * Math.sin(this.airTime * 8)
        } else {
          target = Math.max(this.jump.progress, target)
        }
        const step = JUMP_POSE_RATE * dt
        this.jump.progress += clamp(target - this.jump.progress, -step, step)
      }
      return
    }

    // Standing still, absorb the landing; when moving, go straight on.
    if (!this.jump) return
    this.jump.progress = Math.max(1, this.jump.progress) + dt / JUMP_LAND_TIME
    if (this.jump.state === 'jumpRun' || move.speed !== 0 || this.jump.progress >= 2) this.jump = null
  }

  /** Whether the feet touch down within `REACH_TIME`. */
  private nearGround({ x, y, z }: Vector3, capsuleBottom: number, velocity: Vector3) {
    return !!this.physics.raycastMap({ x, y, z }, { x: 0, y: -1, z: 0 }, capsuleBottom - velocity.y * REACH_TIME)
  }

  /**
   * Point the upper body at the crosshair: bend the spine to the camera pitch,
   * then undo the leg turn. Must be called AFTER `update()` so the next mixer
   * pass doesn't overwrite it.
   */
  applySpineAim(pitch: number) {
    const { forward, right } = this.lean
    this.spineAim.apply(this.object.rotation.y, pitch + forward * CHEST_LEVELLING, -this.legYaw, right * CHEST_LEVELLING, this.leanOut * LEAN_BEND)
    this.prone.apply(this.object, { soleY: this.soleY, aimYaw: this.aimYaw, lean: this.leanOut })
    if (this.climb.isShown) this.climb.apply(null, 0, this.middle, this.stepTime)
  }

  /**
   * Close the hands around the weapon in them. Call after `applySpineAim`.
   * @param target where it is in first person, with what the left hand does there
   */
  holdWeapon(model: Object3D | null, id: WeaponId | null, target: GunTarget | null = null) {
    const still = target ? 1 : 1 - this.animator.armActionShare
    this.handGrip.apply(model, id, 1, still * (1 - this.prone.leftHandShare) * (1 - this.climb.leftHandShare), target)
  }

  /** Fall over at `place`, the middle of the body, and stay down until `revive()`. */
  die(place: Vector3, capsuleBottom: number, fall: Omit<Fall, 'undoPose'>) {
    this.animator.releaseArms()
    // Someone who just left a car is still drawn where they got in.
    this.object.position.set(place.x, place.y - capsuleBottom + this.feetOffset, place.z)
    this.ragdoll?.end()
    this.ragdoll = Ragdoll.start(this.physics, this.object, { ...fall, undoPose: () => this.undoPose() })
    if (!this.ragdoll) this.animator.playDeath('death')
  }

  /** Where the body lies, or null if it isn't thrown around by physics. */
  get fallenAt(): Vector3 | null {
    return this.ragdoll?.position ?? null
  }

  /** Take the dead body out of the physics. */
  endFall() {
    this.ragdoll?.end()
    this.ragdoll = null
  }

  /** Back to the pose of the clips alone. */
  private undoPose() {
    this.handGrip.restore()
    this.climb.restore()
    this.prone.restore()
    this.spineAim.restore()
    this.legIK.restore()
  }

  /** Get back up at once, for a new life. */
  revive() {
    this.endFall()
    this.climb.reset()
    this.animator.revive()
    this.jump = null
    this.airTime = 0
    this.legYaw = 0
    this.weight.reset()
    this.slide.reset()
    this.prone.reset()
    this.leanOut = 0
    this.lastMove = { state: 'idle', speed: 0, legYaw: 0 }
  }

  /** Use instead of `update()` while dead: lie where the body is, facing the same way. */
  updateDead(playerPos: Vector3, capsuleBottom: number, dt: number) {
    if (this.ragdoll) {
      this.ragdoll.pose()
      return
    }
    this.undoPose()
    this.object.position.set(playerPos.x, playerPos.y - capsuleBottom + this.feetOffset, playerPos.z)
    this.object.rotation.x *= Math.exp(-YAW_LERP_RATE * dt)
    this.object.rotation.z *= Math.exp(-YAW_LERP_RATE * dt)
    this.animator.update(dt)
    if (!this.prone.isShown) return
    // Someone who already lies there doesn't fall over.
    this.prone.updateDead(playerPos, dt)
    this.prone.apply(this.object, { soleY: playerPos.y - capsuleBottom, aimYaw: this.aimYaw, lean: 0 })
  }

  /**
   * Show / hide the head bone. Scaling to ~0 collapses the head + hair geometry
   * to a point inside the neck, so in FPP you don't see the back of your own
   * head / face from inside. Restoring scale brings them back for TPP.
   *
   * (We can't just toggle visibility on the SkinnedMesh — all bones share one
   *  mesh — so we scale the bone instead, which is a clean per-bone hide.)
   */
  setHeadVisible(visible: boolean) {
    this.firstPersonBody?.show(!visible)
    if (!this.head) return
    const s = visible ? 1 : 0.0001
    this.head.scale.setScalar(s)
    // Gear around the eyes that hangs on other bones too is a mesh of its own.
    this.object.traverse((node) => {
      if (node.name === 'head' && (node as Mesh).isMesh) node.visible = visible
    })
  }

  /** Middle of the head, for hits on it. */
  getHeadMiddle(out: Vector3): Vector3 | null {
    return this.legIK.headPosition(out)
  }

  /** World position of the head bone — used as the FPP eye anchor so the camera
   *  rides the character's head bob naturally. Returns null if no head bone. */
  getHeadWorldPosition(out: Vector3): Vector3 | null {
    if (!this.head) return null
    this.head.getWorldPosition(out)
    return out
  }
}

/** Crouched, with the legs pointing where the slide goes. */
function slideMove(velocity: Vector3, facingYaw: number): GroundMove {
  const heading = wrapAngle(Math.atan2(velocity.x, velocity.z) - facingYaw)
  return { state: 'crouchIdle', speed: 0, legYaw: clamp(heading, -MAX_LEG_YAW, MAX_LEG_YAW) }
}
