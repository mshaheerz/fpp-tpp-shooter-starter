import {
  BufferGeometry, CameraHelper, DoubleSide, Float32BufferAttribute, LineBasicMaterial, LineSegments, MeshBasicMaterial, MeshNormalMaterial,
  MeshStandardMaterial, Vector3, type Material, type Object3D,
} from 'three'
import { GUI } from 'three/examples/jsm/libs/lil-gui.module.min.js'
import type { NavGrid } from '../ai/NavGrid'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import { loadPhotoSky } from '../weather/photoSky'
import type { WeaponRenderer } from '../weapon/WeaponRenderer'
import { createOptions, type DebugState, type Drawn, type Option, type Value, type View } from './debugOptions'
import { readEnv, writeEnv } from './envValues'
import PlayerDebugger from './PlayerDebugger'
import { WeaponTransformDebugger } from './WeaponTransformDebugger'

const KEY = 'KeyN'
const OWN_MENUS = ['map-menu', 'pause-menu', 'bag-screen', 'gun-screen']
const READOUT_INTERVAL = 500
/** The collision shapes are read again after this many times as long as reading them took. */
const COLLIDER_REST = 20

/** The part of the panel's rows used here; their full types differ for each kind. */
interface Row {
  domElement: HTMLElement
  name(name: string): unknown
}

interface DebugMenuOptions extends Drawn {
  physics: PhysicsSystem
  player: Player
  weapons: WeaponRenderer
  input: InputManager
  getNav: () => NavGrid
}

/** Everything is drawn with one of these instead of its own material. */
const VIEW_MATERIALS: Record<View, Material | null> = {
  game: null,
  'light only': new MeshStandardMaterial({ color: 0xb8b8b8, roughness: 0.9, side: DoubleSide }),
  surfaces: new MeshNormalMaterial({ side: DoubleSide }),
  wireframe: new MeshBasicMaterial({ color: 0x8fd0ff, wireframe: true }),
}

/**
 * Changes the picture while the game runs. Only for development: `main.ts` loads
 * it if the .env file asks for it, and a build leaves it out.
 *
 * What is changed here is put on top of what the game wants before each picture,
 * so it stays through other weather, maps and settings, and none of it is saved.
 */
export class DebugMenu {
  private readonly state: DebugState = {
    view: 'game', showHud: true, showShadowArea: false, showColliders: false, showWalkable: false, timeScale: 1, noDamage: false,
  }
  private readonly options: Option[]
  /** What was changed, by key. */
  private readonly changed = new Map<string, Value>()
  /** From before the first change, for options that the game leaves alone. */
  private readonly originals = new Map<string, Value>()
  private readonly rows = new Map<string, Row>()
  private readonly gui = new GUI({ title: 'Debug menu', width: 330 })
  private readonly readout = document.createElement('pre')
  private isShown = false

  private readonly shadowArea: CameraHelper
  private readonly colliders = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true }))
  private nextColliders = 0
  private walkable: { nav: NavGrid; lines: Object3D } | null = null

  private isSkyShown = true
  private drawStart = 0
  private lastDraw = 0
  private measured = { since: 0, frames: 0, longest: 0, drawing: 0 }

  constructor(private readonly game: DebugMenuOptions) {
    this.options = createOptions(game, this.state)
    this.shadowArea = new CameraHelper(game.scene.sun.shadow.camera)
    this.colliders.frustumCulled = false
    for (const helper of [this.shadowArea, this.colliders]) {
      helper.visible = false
      game.scene.add(helper)
    }
    this.protectPlayer()
    this.build()
    this.show(false)
    for (const [key, value] of readEnv(this.options)) this.change(key, value)
    window.addEventListener('keydown', this.onKeyDown, true)
    // A focused slider or list would keep the keys to itself.
    document.addEventListener('pointerlockchange', () => {
      if (game.input.locked && this.gui.domElement.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    })
  }

  /** While it is, letting go of the mouse doesn't pause the game. */
  isOpen(): boolean {
    return this.isShown
  }

  get timeScale(): number {
    return this.state.timeScale
  }

  /** Call when a session starts, before its shaders are prepared. */
  begin() {
    this.apply()
    for (const option of this.options) if (option.isSlow && this.changed.has(option.key)) put(option, this.changed.get(option.key)!)
  }

  beforeDraw() {
    this.apply()
    const { scene, renderer } = this.game
    const { view, showHud } = this.state
    renderer.hudCanvas.style.visibility = showHud ? '' : 'hidden'
    this.placeHelpers()
    // Only for this picture: the minimap is drawn from the same scene.
    const material = VIEW_MATERIALS[view]
    if (material) {
      scene.three.overrideMaterial = material
      this.isSkyShown = scene.sky.object.visible
      scene.sky.object.visible = false
    }
    this.drawStart = performance.now()
  }

  afterDraw() {
    const { scene } = this.game
    if (scene.three.overrideMaterial) {
      scene.three.overrideMaterial = null
      scene.sky.object.visible = this.isSkyShown
    }
    this.shadowArea.visible = this.colliders.visible = false
    if (this.walkable) this.walkable.lines.visible = false
    this.measure()
  }

  private apply() {
    for (const option of this.options) {
      const value = this.changed.get(option.key)
      if (value !== undefined && !option.isSlow && option.get() !== value) put(option, value)
    }
  }

  private change(key: string, value: Value) {
    const option = this.options.find((one) => one.key === key)!
    if (!this.originals.has(key)) this.originals.set(key, option.get())
    this.changed.set(key, value)
    put(option, value)
    this.rows.get(key)!.domElement.classList.add('is-changed')
  }

  private reset(option: Option) {
    const { key } = option
    if (!this.changed.delete(key)) return
    if (option.restore) option.restore()
    else put(option, this.originals.get(key)!)
    this.originals.delete(key)
    this.rows.get(key)!.domElement.classList.remove('is-changed')
  }

  private resetAll() {
    // The weather first: others go back to what it wants.
    for (const option of [...this.options].sort((a, b) => Number(b.key === 'WEATHER') - Number(a.key === 'WEATHER'))) this.reset(option)
  }

  // ── The panel ─────────────────────────────────────────────────────────────

  private build() {
    const { gui } = this
    gui.domElement.id = 'debug-menu'
    const style = document.createElement('style')
    style.textContent = `
      #debug-menu { z-index: 99999; top: 12px; right: 12px; max-height: calc(100vh - 24px); --name-width: 52%; user-select: none; }
      #debug-menu .is-changed > .name { color: #3fe6c0; }
      #debug-menu pre, #debug-menu p { margin: 0; padding: 6px 8px; font: 11px/1.5 ui-monospace, Consolas, monospace; white-space: pre-wrap; }
      #debug-menu p { font-family: system-ui, sans-serif; opacity: 0.75; }
    `
    document.head.append(style)
    const hint = document.createElement('p')
    hint.textContent = 'N closes it. Click the game to play while it stays open, Esc frees the mouse again. Changed values are yellow; double-click a name to put it back.'
    gui.$children.append(hint, this.readout)

    const actions = {
      copy: () => void this.copy(),
      reset: () => this.resetAll(),
      relight: () => void this.relight(),
      player: () => {
        this.playerTool ??= new PlayerDebugger(this.game.player)
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F7' }))
      },
      weapon: () => {
        if (this.weaponTool) this.weaponTool.dispose()
        this.weaponTool = this.weaponTool ? null : new WeaponTransformDebugger(this.game.weapons)
      },
    }
    this.copyButton = gui.add(actions, 'copy').name(COPY)
    gui.add(actions, 'reset').name('Reset everything')

    const values: any = {}
    const folders = new Map<string, GUI>()
    for (const option of this.options) {
      const { key, folder, label } = option
      Object.defineProperty(values, key, { get: option.get, set: (value: Value) => this.change(key, value) })
      if (!folders.has(folder)) folders.set(folder, gui.addFolder(folder).close())
      const parent = folders.get(folder)!
      const row = option.kind === 'color' ? parent.addColor(values, key)
        : option.kind === 'number' ? parent.add(values, key, option.min, option.max, option.step)
          : option.kind === 'choice' ? parent.add(values, key, [...option.choices]) : parent.add(values, key)
      row.name(label).listen()
      row.$name.title = `VITE_DEBUG_${key}`
      row.$name.addEventListener('dblclick', () => this.reset(option))
      this.rows.set(key, row)
    }
    folders.get('Quality')!.open()
    folders.get('Light in the shade')!.add(actions, 'relight').name('Work out bounced light again')
    folders.get('Game')!.add(actions, 'player').name('Player position and size (F7)')
    folders.get('Game')!.add(actions, 'weapon').name('Weapon in the hand (F8 hides)')
  }

  private playerTool: PlayerDebugger | null = null
  private weaponTool: WeaponTransformDebugger | null = null
  private copyButton!: Row

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== KEY || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
    const { target } = event
    if (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'range') return
    const { input } = this.game
    if (this.isShown) {
      this.show(false)
      // Back to the game, unless one of its own menus is on the screen.
      if (OWN_MENUS.every((id) => document.getElementById(id)!.classList.contains('hidden'))) void input.capture()
    } else {
      // Before the mouse is let go, so that this doesn't pause the game.
      this.show(true)
      if (input.locked) document.exitPointerLock()
    }
  }

  private show(on: boolean) {
    this.isShown = on
    this.gui.show(on)
  }

  /** Lines for the .env file with everything that was changed. */
  private async copy() {
    const text = writeEnv(this.changed)
    try {
      await navigator.clipboard.writeText(text)
      this.copyButton.name('Copied. Paste it into .env')
    } catch {
      console.log(text)
      this.copyButton.name('See the browser console')
    }
    setTimeout(() => this.copyButton.name(COPY), 2500)
  }

  /** The bounced light is worked out for the weather's own light, so do it for the changed one. */
  private async relight() {
    const { scene: { sun, hemi, sky, bounced, three }, weather, renderer } = this.game
    const conditions = {
      ...weather.current,
      sun: { color: sun.color.getHex(), intensity: sun.visible ? sun.intensity : 0 },
      ambient: { sky: hemi.color.getHex(), ground: hemi.groundColor.getHex(), intensity: hemi.intensity },
      toSun: (sky.uniforms.uSun.value as Vector3).toArray(),
    }
    let photo
    if (conditions.photo && three.environment) {
      const { coarse } = await loadPhotoSky(renderer.gl, conditions.photo)
      photo = { ...coarse, data: coarse.data.map((value) => value * three.environmentIntensity) }
    }
    bounced.setLight(conditions, photo)
  }

  private protectPlayer() {
    const { player } = this.game
    const takeDamage = player.takeDamage.bind(player)
    player.takeDamage = (...hit) => !this.state.noDamage && takeDamage(...hit)
  }

  // ── Helpers in the world ──────────────────────────────────────────────────

  private placeHelpers() {
    const { showShadowArea, showColliders, showWalkable } = this.state
    this.shadowArea.visible = showShadowArea
    if (showShadowArea) this.shadowArea.update()
    this.colliders.visible = showColliders
    if (showColliders && performance.now() > this.nextColliders) this.readColliders()
    if (showWalkable) this.showWalkable()
  }

  private readColliders() {
    const start = performance.now()
    const { vertices, colors } = this.game.physics.world.debugRender()
    const { geometry } = this.colliders
    geometry.dispose()
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 4))
    const end = performance.now()
    this.nextColliders = end + (end - start) * COLLIDER_REST
  }

  private showWalkable() {
    const nav = this.game.getNav()
    if (this.walkable?.nav !== nav) {
      this.walkable?.lines.removeFromParent()
      this.walkable = { nav, lines: nav.buildDebugObject() }
      this.game.scene.add(this.walkable.lines)
    }
    this.walkable.lines.visible = true
  }

  // ── Numbers ───────────────────────────────────────────────────────────────

  private measure() {
    const now = performance.now()
    const { measured } = this
    if (this.lastDraw) measured.longest = Math.max(measured.longest, now - this.lastDraw)
    this.lastDraw = now
    measured.frames++
    measured.drawing += now - this.drawStart
    const time = now - measured.since
    if (time < READOUT_INTERVAL) return
    if (this.isShown) {
      const { render, memory, programs } = this.game.renderer.gl.info
      const { width, height } = this.game.renderer.gl.domElement
      const { bounced } = this.game.scene
      this.readout.textContent = [
        `${Math.round((measured.frames * 1000) / time)} fps   ${(time / measured.frames).toFixed(1)} ms   longest ${measured.longest.toFixed(1)} ms`,
        `drawing takes the processor ${(measured.drawing / measured.frames).toFixed(1)} ms`,
        `${render.calls} draws   ${render.triangles.toLocaleString('en')} triangles`,
        `${memory.textures} textures   ${memory.geometries} shapes   ${programs?.length ?? 0} shaders`,
        `${width} x ${height} pixels   bounced light took ${(bounced.duration / 1000).toFixed(1)} s`,
      ].join('\n')
    }
    Object.assign(measured, { since: now, frames: 0, longest: 0, drawing: 0 })
  }
}

const COPY = 'Copy changes for .env'

/** `value` came from the same option, so it has the right type. */
function put(option: Option, value: Value) {
  (option.set as (value: Value) => void)(value)
}
