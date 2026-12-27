import {
  AnimationMixer,
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type AnimationAction,
  type Object3D,
} from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadCharacterAssets, type CharacterAssets } from '../character/characterAssets'
import { getCharacterDefinition } from '../character/characterRegistry'
import { HandGrip } from '../character/HandGrip'
import { findBoneByAnySuffix } from '../character/rigHelpers'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'
import { createWeaponModel, mountWeapon } from '../weapon/weaponModel'

/** Resting angle of the soldier, turned a little toward the menu. */
const REST_ANGLE = -0.45
/** Radians turned per dragged pixel. */
const DRAG_SPEED = 0.01

/**
 * A small self-contained 3D viewer for the main menu. Renders the currently
 * selected character into its own canvas, standing idle with a rifle. Dragging
 * turns the character.
 *
 * It owns a dedicated `WebGLRenderer` separate from the game renderer. The loop
 * only runs between `start()` and `stop()`, so it costs nothing during gameplay
 * (the menu calls `start()` on show and `stop()` on hide).
 *
 * Assets are loaded via the shared {@link loadCharacterAssets} (same rescaling
 * the game uses) and cached per-character so re-selecting is instant.
 */
export class CharacterPreview {
  private renderer: WebGLRenderer | null = null
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(32, 1, 0.1, 100)
  /** Turned by dragging; the model is parented here. */
  private readonly turntable = new Group()
  private canvas: HTMLCanvasElement | null = null

  private current: Object3D | null = null
  private gun: Object3D | null = null
  private gunId: WeaponId = 'ak47'
  /** The gun in the hands now, while `gunId` may still be loading. */
  private heldId: WeaponId | null = null
  private mixer: AnimationMixer | null = null
  private idleAction: AnimationAction | null = null
  private handGrip: HandGrip | null = null

  /** Cache of loaded assets keyed by character id. */
  private readonly cache = new Map<string, CharacterAssets>()
  /** Guards against a stale async load swapping in after a newer selection. */
  private loadToken = 0
  private currentId: string | null = null

  private running = false
  private rafId = 0
  private lastTime = 0
  private angle = REST_ANGLE

  constructor() {
    this.scene.background = null
    this.scene.add(this.turntable)

    const hemi = new HemisphereLight(0xe4eefc, 0x4a5262, 1.7)
    this.scene.add(hemi)

    // Daylight from the front right, with a cool rim from behind for shape.
    const key = new DirectionalLight(0xfff4e0, 2.8)
    key.position.set(2.5, 3.5, 3)
    this.scene.add(key)
    const rim = new DirectionalLight(0x8fb6ff, 1.4)
    rim.position.set(-3, 2, -2.5)
    this.scene.add(rim)
  }

  /** Attach to a canvas element. Safe to call once. */
  mount(canvas: HTMLCanvasElement) {
    if (this.renderer) return
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
    this.renderer.setClearColor(new Color(0x000000), 0)
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    this.resize()

    canvas.addEventListener('pointerdown', (event) => canvas.setPointerCapture(event.pointerId))
    canvas.addEventListener('pointermove', (event) => {
      if (canvas.hasPointerCapture(event.pointerId)) this.angle += event.movementX * DRAG_SPEED
    })
  }

  /** Match the renderer + camera to the canvas's CSS box. */
  resize() {
    if (!this.renderer || !this.canvas) return
    const w = Math.max(1, this.canvas.clientWidth)
    const h = Math.max(1, this.canvas.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** Swap to a different character. Debounced via a load token; no-op if same. */
  setCharacter(id: string) {
    if (id === this.currentId && this.current) return
    this.currentId = id
    const token = ++this.loadToken

    const cached = this.cache.get(id)
    if (cached) {
      this.applyAssets(cached)
      return
    }

    const definition = getCharacterDefinition(id)
    loadCharacterAssets(definition)
      .then((assets) => {
        if (token !== this.loadToken) return // a newer selection won
        this.cache.set(id, assets)
        this.applyAssets(assets)
      })
      .catch((e) => {
        console.warn('[CharacterPreview] failed to load', id, e)
        // Graceful: leave whatever was showing (or nothing).
      })
  }

  /** Clone the template, parent it, frame the camera, and start the idle clip. */
  private applyAssets(assets: CharacterAssets) {
    // Tear down the previous model.
    if (this.current) {
      this.turntable.remove(this.current)
      this.current = null
    }
    this.idleAction?.stop()
    this.idleAction = null
    this.mixer = null

    const model = cloneSkeleton(assets.baseRoot)
    // Sit the feet on the turntable origin so all rigs share a ground plane.
    model.position.y = -bottomOf(model)
    this.turntable.add(model)
    this.current = model
    this.angle = REST_ANGLE

    this.handGrip = new HandGrip(model)
    this.gun = null
    void this.holdGun()

    const clip = assets.clips.get('idle') ?? assets.clips.values().next().value ?? null
    if (clip) {
      this.mixer = new AnimationMixer(model)
      this.idleAction = this.mixer.clipAction(clip)
      this.idleAction.play()
    }

    this.frameCamera(model)
  }

  /** Put another gun in the soldier's hands. */
  setGun(id: WeaponId) {
    if (id === this.gunId) return
    this.gunId = id
    void this.holdGun()
  }

  private async holdGun() {
    const { current: model, gunId } = this
    if (!model) return
    const gun = await createWeaponModel(gunId)
    // Another soldier or gun was picked meanwhile.
    if (model !== this.current || gunId !== this.gunId) return
    this.gun?.removeFromParent()
    this.gun = gun
    this.heldId = gunId
    const hand = findBoneByAnySuffix(model, ['RightHand'])
    if (hand) mountWeapon(gun, hand, WEAPONS[gunId].mount)
  }

  /** Fit the model from the knees up, so it stands large in the menu. */
  private frameCamera(model: Object3D) {
    const box = new Box3().setFromObject(model)
    const size = new Vector3()
    const center = new Vector3()
    box.getSize(size)
    box.getCenter(center)

    const height = Math.max(0.5, size.y)
    const target = new Vector3(center.x, center.y + height * 0.17, center.z)
    const fovRad = (this.camera.fov * Math.PI) / 180
    const dist = (height * 0.4) / Math.tan(fovRad / 2)

    this.camera.position.set(target.x, target.y, target.z + dist)
    this.camera.lookAt(target)
  }

  /** Begin the render loop. Idempotent. */
  start() {
    if (this.running) return
    this.running = true
    this.lastTime = 0
    this.resize()
    const loop = (t: number) => {
      if (!this.running) return
      this.rafId = requestAnimationFrame(loop)
      const dt = this.lastTime ? Math.min(0.05, (t - this.lastTime) / 1000) : 0
      this.lastTime = t
      this.turntable.rotation.y += (this.angle - this.turntable.rotation.y) * (1 - Math.exp(-10 * dt))
      this.handGrip?.restore()
      this.mixer?.update(dt)
      this.handGrip?.apply(this.gun, this.heldId)
      this.renderer?.render(this.scene, this.camera)
    }
    this.rafId = requestAnimationFrame(loop)
  }

  /** Pause the render loop (no GPU/CPU cost while stopped). Idempotent. */
  stop() {
    this.running = false
    if (this.rafId) cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.lastTime = 0
  }

  /** Release GPU resources. The preview is unusable after this. */
  dispose() {
    this.stop()
    this.idleAction?.stop()
    this.renderer?.dispose()
    this.renderer = null
    this.cache.clear()
  }
}

/** Distance from a model's origin down to its lowest point (for floor placement). */
function bottomOf(model: Object3D): number {
  return new Box3().setFromObject(model).min.y
}
