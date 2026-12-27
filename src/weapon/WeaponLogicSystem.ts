import RAPIER from '@dimforge/rapier3d-compat'
import { WEAPONS, type AmmoKind, type WeaponId, type WeaponStats } from './WeaponData'
import { isMainGun, MAIN_GUNS, type MainGun } from './loadout'
import { ScopeKit } from './scopes'
import type { MeleeAttack } from './MeleeAttack'
import { THROWABLES_PER_LIFE, type ThrowableId } from './throwables'
import type { WeaponShooter } from './WeaponShooter'
import type { SoundName } from '../audio/soundBank'
import type { InputManager } from '../InputManager'
import type { CameraRig } from '../Camera'
import type { ThirdPersonCharacter } from '../character/ThirdPersonCharacter'
import { HeldButton, TAP_TIME } from '../common/HeldButton'
import { settings } from '../settings'
import { MOVE_SPEED_THRESHOLD, RUN_SPEED_THRESHOLD } from '../character/locomotionConstants'

/** Seconds the gun stays up after the last shot, so bursts don't lower it. */
const FIRE_POSE_TIME = 0.3

/** When each reload sound plays, as a fraction of the reload. */
const RELOAD_SOUNDS: Record<WeaponId, Array<[number, SoundName]>> = {
  ak47: [[0.18, 'rifleMagOut'], [0.55, 'rifleMagIn'], [0.82, 'rifleBolt']],
  pistol: [[0.18, 'pistolMagOut'], [0.5, 'pistolMagIn'], [0.8, 'pistolSlide']],
  knife: [],
  vx9: [[0.18, 'rifleMagOut'], [0.55, 'rifleMagIn'], [0.82, 'rifleBolt']],
  launcher: [[0.3, 'rifleMagIn'], [0.85, 'rifleBolt']],
  sniper: [[0.18, 'rifleMagOut'], [0.55, 'rifleMagIn'], [0.82, 'rifleBolt']],
}
const DRAW_SOUNDS: Record<WeaponId, SoundName> = { ak47: 'rifleBolt', pistol: 'pistolSlide', knife: 'rustle', vx9: 'rifleBolt', launcher: 'rustle', sniper: 'rifleBolt' }
/** Lying down steadies the gun: what is left of the recoil. */
const PRONE_RECOIL = 0.6
/** Seconds between clicks when holding the trigger on an empty gun. */
const DRY_FIRE_INTERVAL = 0.35
/** Knife attacks take turns. Their clips reach the target after `STRIKE_TIME` seconds. */
const KNIFE_ATTACKS = ['knife_slash', 'knife_thrust']
const STRIKE_TIME = 0.13

const ALL_WEAPONS = Object.keys(WEAPONS) as WeaponId[]
/** What draws the main guns, in the order of their places. Only the debug menu fills more than two. */
const MAIN_KEYS = ['1', '2', '5', '6']
const PISTOL_KEY = '3'
const KNIFE_KEY = '4'
/** With every gun from the debug menu there are at least this many rounds. Little enough to leave room in the bag. */
const DEBUG_RESERVE: Reserve = { rifle: 60, pistol: 30, rocket: 1 }

type State = 'Idle' | 'Firing' | 'Reloading' | 'Switching'

/** Rounds in the magazine of each gun. */
type Loaded = Record<WeaponId, number>
/** Rounds in the bag. */
type Reserve = Record<AmmoKind, number>

const fullMags = () => Object.fromEntries(ALL_WEAPONS.map((id) => [id, WEAPONS[id].magSize])) as Loaded

/** What these weapons come with, together. */
function fullReserve(weapons: Iterable<WeaponId> = ALL_WEAPONS): Reserve {
  const reserve: Reserve = { rifle: 0, pistol: 0, rocket: 0 }
  for (const id of weapons) {
    const { ammo, reserve: rounds } = WEAPONS[id]
    if (ammo) reserve[ammo] += rounds
  }
  return reserve
}

/**
 * Per-weapon FSM driving the rate-of-fire, reload, and switch timers. Sits
 * between input and the renderer/shooter; on `fire()` it asks `WeaponShooter`
 * for the raycast and plays the matching clip on the character, which is what
 * both the first and third person views show.
 */
export class WeaponLogicSystem {
  state: State = 'Idle'
  current: WeaponId = 'ak47'
  loaded: Loaded = fullMags()
  reserve: Reserve = fullReserve()
  readonly scopes = new ScopeKit()
  /** Grenades that the player carries. */
  throwables: Record<ThrowableId, number> = { grenade: 0, smoke: 0 }
  /** How the arms are held for a throw; the gun is put away meanwhile. */
  throwPose: string | null = null
  /** What the player carries. */
  owned = new Set<WeaponId>(ALL_WEAPONS)
  /** Which main gun is in which place, so that it keeps its key when another is dropped. */
  private places: Array<MainGun | null> = [...MAIN_GUNS]
  /** Set from the debug menu. */
  private hasAllGuns = false
  private timeSinceShot = 1e9
  private timer = 0
  private dryFireTimer = 0
  /** Seconds until the knife lands, or null when it isn't on its way. */
  private strikeTimer: number | null = null
  private knifeAttacks = 0
  /** Seconds until the bolt is worked after a shot, or null when it isn't due. */
  private boltTimer: number | null = null
  private readonly aimButton = new HeldButton()
  private wasAimPressed = false
  /** The press of the aim button that is going on, for telling a quick one in third person. */
  private aimPress: { time: number; closes: boolean } | null = null

  onSound?: (name: SoundName) => void
  /** A reload or knife attack began: the arm clip and its speed. */
  onAction?: (clip: string, speed: number) => void
  onShot?: () => void
  /** The bolt of the gun in the hands is worked, which takes this long (s). */
  onBolt?: (time: number) => void
  /** The player is lying down. */
  isProne = false
  /** The player leans out. */
  isLeaning = false
  /** The clip the arms hold, or null. */
  armPose: string | null = null

  constructor(
    private input: InputManager,
    private camera: CameraRig,
    private shooter: WeaponShooter,
    private melee: MeleeAttack,
    private character: ThirdPersonCharacter,
    private playerBody: RAPIER.RigidBody,
    private onEquip: (id: WeaponId) => Promise<void>,
  ) {
    this.scopes.fill()
  }

  /** These main guns, the pistol and the knife with full ammo, ready to fire, for a new life or round. */
  resupply(guns: readonly MainGun[] = MAIN_GUNS) {
    const before = this.places.join()
    this.places = MAIN_KEYS.map(() => null)
    this.owned = new Set<WeaponId>(['pistol', 'knife'])
    for (const id of this.hasAllGuns ? new Set([...guns, ...MAIN_GUNS]) : guns) this.own(id)
    this.loaded = fullMags()
    this.reserve = fullReserve(this.owned)
    this.throwables = { grenade: THROWABLES_PER_LIFE, smoke: THROWABLES_PER_LIFE }
    this.scopes.fill()
    this.state = 'Idle'
    this.timer = 0
    this.strikeTimer = null
    this.boltTimer = null
    this.character.animator.releaseArms()
    const best = this.best
    if (best !== this.current && (!this.owned.has(this.current) || this.places.join() !== before)) this.draw(best)
  }

  /** Every gun, whatever the mode gives. Without it, the usual ones come with the next life. */
  get allGuns(): boolean {
    return this.hasAllGuns
  }

  set allGuns(on: boolean) {
    this.hasAllGuns = on
    if (on) this.takeAllGuns()
  }

  private takeAllGuns() {
    for (const id of ALL_WEAPONS) {
      if (this.owned.has(id)) continue
      this.own(id)
      this.loaded[id] = WEAPONS[id].magSize
    }
    for (const kind of Object.keys(DEBUG_RESERVE) as AmmoKind[]) this.reserve[kind] = Math.max(this.reserve[kind], DEBUG_RESERVE[kind])
    this.scopes.addMissing()
  }

  private own(id: WeaponId) {
    this.owned.add(id)
    if (isMainGun(id) && !this.places.includes(id)) this.places[this.places.indexOf(null)] = id
  }

  /** What the player carries, in the order of the keys that draw it. */
  get carried(): Array<{ id: WeaponId; key: string }> {
    const list = this.places.flatMap((id, i) => (id ? [{ id: id as WeaponId, key: MAIN_KEYS[i] }] : []))
    if (this.owned.has('pistol')) list.push({ id: 'pistol', key: PISTOL_KEY })
    if (this.owned.has('knife')) list.push({ id: 'knife', key: KNIFE_KEY })
    return list.sort((a, b) => Number(a.key) - Number(b.key))
  }

  /** Fill the bag with rounds and grenades; what is in the guns stays. */
  restock() {
    this.reserve = fullReserve()
    this.throwables = { grenade: THROWABLES_PER_LIFE, smoke: THROWABLES_PER_LIFE }
  }

  /** Take away everything but the knife and these guns with the rounds in them, and draw the best one. */
  setLoadout(guns: Partial<Loaded>, reserve: Partial<Reserve> = {}) {
    this.places = MAIN_KEYS.map(() => null)
    this.owned = new Set<WeaponId>(['knife'])
    for (const id of ALL_WEAPONS) {
      if (guns[id] !== undefined) this.own(id)
      this.loaded[id] = guns[id] ?? 0
    }
    this.reserve = { rifle: 0, pistol: 0, rocket: 0, ...reserve }
    this.throwables = { grenade: 0, smoke: 0 }
    this.scopes.clear()
    this.requestSwitch(this.best)
    if (this.hasAllGuns) this.takeAllGuns()
  }

  private get best(): WeaponId {
    return this.carried[0].id
  }

  /** Pick up a gun with `rounds` in it, or only those if there already is one. */
  give(id: WeaponId, rounds = WEAPONS[id].magSize) {
    const { ammo } = WEAPONS[id]
    if (this.owned.has(id)) {
      if (ammo) this.reserve[ammo] += rounds
      return
    }
    this.own(id)
    this.loaded[id] = rounds
    this.requestSwitch(id)
  }

  /** Let go of a gun. Its scope stays in the bag. Returns the rounds in it, or null if there is no such gun. */
  giveUp(id: WeaponId): number | null {
    if (id === 'knife' || !this.owned.has(id)) return null
    this.scopes.unfit(id)
    this.owned.delete(id)
    this.places = this.places.map((other) => (other === id ? null : other))
    if (this.current === id) this.requestSwitch(this.best)
    const rounds = this.loaded[id]
    this.loaded[id] = 0
    return rounds
  }

  /** Rounds in the bag for the weapon in the hands. */
  get spareRounds(): number {
    return this.stats.ammo ? this.reserve[this.stats.ammo] : 0
  }

  /** The gun is pointed at something, so the hands can't let go of it. */
  get isAiming(): boolean {
    return this.throwPose !== null || this.camera.ads || this.camera.nearsEye || this.hasJustFired || this.input.lmb || this.state === 'Reloading'
  }

  /** True for a moment after a shot or a stab. */
  get hasJustFired(): boolean {
    return this.timeSinceShot < FIRE_POSE_TIME
  }

  get stats(): WeaponStats {
    return WEAPONS[this.current]
  }

  /** 0..1 through the reload, or null when not reloading. */
  get reloadProgress(): number | null {
    return this.state === 'Reloading' ? 1 - this.timer / this.stats.reloadTime : null
  }

  /** 0 when the weapon was just drawn, 1 once it is ready. */
  get drawn(): number {
    return this.state === 'Switching' ? 1 - Math.max(0, this.timer) / this.stats.switchTime : 1
  }

  requestSwitch(id: WeaponId) {
    if (id === this.current || !this.owned.has(id)) return
    this.onSound?.(DRAW_SOUNDS[id])
    this.draw(id)
  }

  private draw(id: WeaponId) {
    // Switching also abandons a reload, so its animation must not keep playing.
    this.character.animator.cancelArmAction()
    this.strikeTimer = null
    this.boltTimer = null
    this.current = id
    this.state = 'Switching'
    this.timer = this.stats.switchTime
    // Equip immediately; timer just blocks firing.
    void this.onEquip(id)
  }

  /** Take the hands off the gun: a reload stops, and so does aiming. */
  interrupt() {
    if (this.state === 'Reloading') this.state = 'Idle'
    this.character.animator.cancelArmAction()
    this.strikeTimer = null
    this.dropAim()
  }

  requestReload() {
    if (this.state !== 'Idle' || this.throwPose) return
    const s = this.stats
    if (this.loaded[this.current] >= s.magSize || this.spareRounds <= 0) return
    this.state = 'Reloading'
    this.timer = s.reloadTime
    // Match the clip to the weapon's reload time so it ends when the reload does.
    const clip = this.character.animator.getClip('reload_rifle')
    if (clip) this.act('reload_rifle', clip.duration / s.reloadTime)
  }

  update(dt: number) {
    this.timeSinceShot += dt
    this.dryFireTimer -= dt

    if (this.state === 'Switching') {
      this.timer -= dt
      if (this.timer <= 0) this.state = 'Idle'
    } else if (this.state === 'Reloading') {
      const before = this.reloadProgress ?? 0
      this.timer -= dt
      const now = this.reloadProgress ?? 1
      for (const [at, sound] of RELOAD_SOUNDS[this.current]) if (before < at && now >= at) this.onSound?.(sound)
      if (this.timer <= 0) {
        const { ammo, magSize } = this.stats
        const take = Math.min(magSize - this.loaded[this.current], this.spareRounds)
        this.loaded[this.current] += take
        if (ammo) this.reserve[ammo] -= take
        this.state = 'Idle'
      }
    }

    if (this.input.wasPressed('KeyR')) this.requestReload()

    const isMelee = this.current === 'knife'
    // The knife has nothing to aim.
    const wantAds = this.readAimButton(dt) && !isMelee && this.state !== 'Reloading' && this.state !== 'Switching' && !this.throwPose
    this.camera.ads = wantAds
    this.camera.scope = this.scopes.sightOn(this.current)

    if (this.strikeTimer !== null) {
      this.strikeTimer -= dt
      if (this.strikeTimer <= 0) {
        this.strikeTimer = null
        this.melee.strike(this.camera, this.stats, this.playerBody)
        this.camera.shake(this.stats.cameraShake)
      }
    }

    if (this.boltTimer !== null) {
      this.boltTimer -= dt
      if (this.boltTimer <= 0) {
        this.boltTimer = null
        this.shooter.ejectShell(this.camera)
        this.onSound?.('rifleBolt')
        this.onBolt?.(this.stats.bolt!.time)
      }
    }

    if (this.state === 'Idle' && this.input.lmb && !this.throwPose) {
      const s = this.stats
      const interval = 60 / s.rpm
      if (this.timeSinceShot >= interval) {
        if (isMelee) {
          this.act(KNIFE_ATTACKS[this.knifeAttacks++ % KNIFE_ATTACKS.length], 1)
          this.onSound?.('swing')
          this.strikeTimer = STRIKE_TIME
          this.timeSinceShot = 0
        } else if (s.magSize > 0 && this.loaded[this.current] <= 0) {
          // Out of mag — auto-reload.
          this.requestReload()
          if (this.dryFireTimer <= 0) {
            this.onSound?.('dryFire')
            this.dryFireTimer = DRY_FIRE_INTERVAL
          }
        } else {
          this.fireOnce()
          this.timeSinceShot = 0
        }
      }
    }

    this.armPose = this.throwPose ?? this.pickArmPose(wantAds || this.camera.nearsEye)
    this.character.animator.setArmPose(this.armPose)
  }

  /**
   * Whether to aim. In first person, or if the player wants that in third person
   * too, the button opens the scope. Otherwise holding it aims over the shoulder,
   * and a quick press opens the scope until the next press.
   */
  private readAimButton(dt: number): boolean {
    const { camera } = this
    const { rmb } = this.input
    const pressed = rmb && !this.wasAimPressed
    const released = !rmb && this.wasAimPressed
    this.wasAimPressed = rmb

    if (this.state === 'Switching') this.aimButton.drop()
    if (camera.mode === 'FPP' || settings.directScope || !this.scopes.sightOn(this.current) || this.state === 'Switching') {
      const aims = this.aimButton.read(rmb, settings.aimButton, dt) || (settings.aimWhileLeaning && this.isLeaning)
      camera.scopeOpen = aims && camera.mode === 'TPP' && settings.directScope
      this.aimPress = null
      return aims
    }
    this.aimButton.drop()
    if (pressed) {
      this.aimPress = { time: 0, closes: camera.scopeOpen }
      camera.scopeOpen = false
    } else if (this.aimPress) {
      this.aimPress.time += dt
      if (released) {
        if (this.aimPress.time < TAP_TIME && !this.aimPress.closes) camera.scopeOpen = true
        this.aimPress = null
      }
    }
    if (camera.scopeOpen) return true
    // A press that closes the scope doesn't aim unless it is held on.
    return rmb && !(this.aimPress?.closes && this.aimPress.time < TAP_TIME)
  }

  /** Stop aiming, also after a tap. */
  dropAim() {
    this.aimButton.drop()
    this.aimPress = null
    this.camera.stopAiming()
  }

  /** Play a clip on the arms, here and for everyone else. */
  act(clip: string, speed: number) {
    this.character.animator.playArmAction(clip, speed)
    this.onAction?.(clip, speed)
  }

  /** How the arms hold the weapon right now; null follows the movement clip. */
  private pickArmPose(aiming: boolean): string | null {
    const { x, z } = this.playerBody.linvel()
    const speed = Math.hypot(x, z)
    const moving = speed > MOVE_SPEED_THRESHOLD
    const shooting = this.timeSinceShot < FIRE_POSE_TIME

    if (this.current === 'knife') return 'knife_hold'
    if (this.isProne && !shooting) return this.current === 'pistol' ? 'pistol_idle' : 'aim_idle'
    if (this.current === 'pistol') {
      // The pistol movement clips already aim, except the crouched ones, which
      // are made for a rifle. Shooting needs the steadier standing hold.
      const crouchWalking = moving && this.character.locomotion.startsWith('crouch')
      return shooting || aiming || crouchWalking ? 'pistol_idle' : null
    }

    if (shooting) return 'firing_rifle'
    // The gun stays up until the next round is in.
    const { bolt } = this.stats
    if (bolt && this.timeSinceShot < bolt.delay + bolt.time) return 'aim_idle'
    // The walk clip carries the rifle in one hand, and in first person the
    // relaxed poses hold it below the view.
    const walking = moving && speed < RUN_SPEED_THRESHOLD
    return aiming || walking || this.camera.mode === 'FPP' ? 'aim_idle' : null
  }

  private fireOnce() {
    const s = this.stats
    if (s.magSize > 0) this.loaded[this.current]--

    this.boltTimer = s.bolt?.delay ?? null

    // Recoil + shake reduced while aiming (cleaner tracking).
    const adsFactor = this.camera.adsFactor
    const recoilMul = (1 - adsFactor * 0.6) * (this.isProne ? PRONE_RECOIL : 1)
    const shakeMul = 1 - adsFactor * 0.5

    this.onShot?.()
    // Visuals + sounds.
    this.shooter.fire(this.camera, s, this.playerBody, this.isProne, (amount) => this.camera.shake(amount * shakeMul))

    // Recoil pitch/yaw kicks (small, additive; reduced while aiming).
    this.camera.pitch += s.recoil.pitch * recoilMul
    this.camera.yaw += (Math.random() - 0.5) * s.recoil.yaw * 2 * recoilMul

    // Note: firing animation is started/stopped in update() based on LMB hold;
    // we deliberately do NOT restart it here per shot or the arm-raise snaps.
  }
}
