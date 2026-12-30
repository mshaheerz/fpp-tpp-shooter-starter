import {
  ACESFilmicToneMapping, AgXToneMapping, BasicShadowMap, CineonToneMapping, Color, LinearToneMapping, NeutralToneMapping, NoToneMapping,
  PCFShadowMap, PCFSoftShadowMap, ReinhardToneMapping, SRGBColorSpace, Vector3, VSMShadowMap,
  type Fog, type Mesh, type ShadowMapType, type Texture, type ToneMapping,
} from 'three'
import type { CameraRig } from '../Camera'
import type { Renderer } from '../Renderer'
import { playerLight } from '../light/playerLight'
import type { Scene } from '../Scene'
import { RESOLUTIONS, savedSettings, settings, SHADOWS, trySettings, VIEW_DISTANCES, type Graphics } from '../settings'
import { CONDITIONS, pickConditions, type ConditionsId } from '../weather/conditions'
import type { Weather } from '../weather/Weather'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'

export type Value = number | boolean | string

interface Base<T extends Value> {
  /** `VITE_DEBUG_<key>` in the .env file. */
  key: string
  folder: string
  label: string
  /** What is drawn right now. */
  get: () => T
  set: (value: T) => void
  /** Go back to what the game wants. Without it, the value from before the first change is set. */
  restore?: () => void
  /** Only when it is changed or a session starts, because it is a lot of work. */
  isSlow?: boolean
}

export type Option =
  | (Base<number> & { kind: 'number'; min: number; max: number; step: number })
  | (Base<boolean> & { kind: 'switch' })
  | (Base<string> & { kind: 'color' })
  | (Base<string> & { kind: 'choice'; choices: readonly string[] })

export const VIEWS = ['game', 'light only', 'surfaces', 'wireframe'] as const
export type View = (typeof VIEWS)[number]

/** What the menu itself keeps track of. */
export interface DebugState {
  view: View
  showHud: boolean
  showShadowArea: boolean
  showColliders: boolean
  showWalkable: boolean
  timeScale: number
  noDamage: boolean
}

export interface Drawn {
  renderer: Renderer
  scene: Scene
  cam: CameraRig
  weather: Weather
  logic: WeaponLogicSystem
}

const TONES: Record<string, ToneMapping> = {
  none: NoToneMapping, linear: LinearToneMapping, reinhard: ReinhardToneMapping, cineon: CineonToneMapping,
  aces: ACESFilmicToneMapping, agx: AgXToneMapping, neutral: NeutralToneMapping,
}
const SHADOW_EDGES: Record<string, ShadowMapType> = { hard: BasicShadowMap, medium: PCFShadowMap, soft: PCFSoftShadowMap, blurred: VSMShadowMap }

const nameOf = <T>(names: Record<string, T>, value: T) => Object.keys(names).find((name) => names[name] === value) ?? ''
const hex = (color: Color) => `#${color.getHexString()}`
/** Farther than anything, so that no haze is seen. */
const NO_HAZE = 1e5
/** How far (m) behind the middle of the shadows the sun has to see. */
const SHADOW_DEPTH = 160

const _color = new Color()
const _toSun = new Vector3()

/** Everything about the picture that can be changed while playing. Later ones win over earlier ones. */
export function createOptions({ renderer: { gl }, scene, cam, weather, logic }: Drawn, state: DebugState): Option[] {
  const { sun, hemi, three, sky, bounced } = scene
  const { camera: shadowCamera } = sun.shadow
  const fog = three.fog as Fog
  const options: Option[] = []
  let folder = ''

  const number = (key: string, label: string, [min, max, step]: [number, number, number], get: () => number, set: (value: number) => void, more: Partial<Base<number>> = {}) =>
    options.push({ kind: 'number', key, folder, label, min, max, step, get, set, ...more })
  const toggle = (key: string, label: string, get: () => boolean, set: (value: boolean) => void, restore?: () => void) =>
    options.push({ kind: 'switch', key, folder, label, get, set, restore })
  const color = (key: string, label: string, get: () => string, set: (value: string) => void, restore?: () => void) =>
    options.push({ kind: 'color', key, folder, label, get, set, restore })
  const choice = (key: string, label: string, choices: readonly string[], get: () => string, set: (value: string) => void, restore?: () => void) =>
    options.push({ kind: 'choice', key, folder, label, choices, get, set, restore })

  /** The sky's colours are display values. */
  const skyColor = (key: string, label: string, uniform: string, usual: () => number) => {
    const set = (value: string | number) => {
      const { r, g, b } = _color.set(value).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)
      sky.uniforms[uniform].value.set(r, g, b)
    }
    const get = () => {
      const { x, y, z } = sky.uniforms[uniform].value as Vector3
      return hex(_color.setRGB(x, y, z, SRGBColorSpace))
    }
    color(key, label, get, set, () => set(usual()))
  }

  folder = 'Quality'
  const tryOut = (change: Partial<Graphics>) => trySettings(change)
  const chosen = (key: keyof Graphics) => () => trySettings({ [key]: savedSettings[key] })
  toggle('BOUNCED_LIGHT', 'Bounced light', () => settings.bouncedLight, (bouncedLight) => tryOut({ bouncedLight }), chosen('bouncedLight'))
  toggle('SOFT_THINGS', 'Moving cloth and ropes', () => settings.softThings, (softThings) => tryOut({ softThings }), chosen('softThings'))
  choice('SHADOWS', 'Shadows', SHADOWS, () => settings.shadows, (value) => tryOut({ shadows: value as Graphics['shadows'] }), chosen('shadows'))
  choice('RESOLUTION', 'Resolution', RESOLUTIONS.map(String), () => String(settings.resolution),
    (value) => tryOut({ resolution: Number(value) as Graphics['resolution'] }), chosen('resolution'))
  choice('VIEW_DISTANCE', 'View distance', VIEW_DISTANCES, () => settings.viewDistance,
    (value) => tryOut({ viewDistance: value as Graphics['viewDistance'] }), chosen('viewDistance'))
  toggle('END_AT_HAZE', 'Stop drawing at the haze', () => settings.endAtHaze, (endAtHaze) => tryOut({ endAtHaze }), chosen('endAtHaze'))
  const textures = createTextureSharpness()
  number('TEXTURE_SHARPNESS', 'Slanted textures (0 = usual)', [0, gl.capabilities.getMaxAnisotropy(), 1], () => textures.current, (value) => textures.set(scene, value), { isSlow: true })

  folder = 'Weather and sky'
  choice('WEATHER', 'Weather', CONDITIONS.map(({ id }) => id), () => weather.current.id, (id) => weather.set(pickConditions(id as ConditionsId)))
  toggle('SKY', 'Show the sky', () => sky.object.visible, (visible) => { sky.object.visible = visible })
  number('CLOUDS', 'Clouds (drawn sky)', [-0.2, 0.5, 0.01], () => sky.uniforms.uCover.value, (value) => { sky.uniforms.uCover.value = value },
    { restore: () => { sky.uniforms.uCover.value = weather.current.sky.cover } })
  number('STARS', 'Stars (drawn sky)', [0, 1, 0.01], () => sky.uniforms.uStars.value, (value) => { sky.uniforms.uStars.value = value },
    { restore: () => { sky.uniforms.uStars.value = weather.current.sky.stars } })
  skyColor('SKY_TOP', 'Top (drawn sky)', 'uZenith', () => weather.current.sky.zenith)
  skyColor('SKY_MIDDLE', 'Middle (drawn sky)', 'uMiddle', () => weather.current.sky.middle)
  skyColor('SKY_GLOW', 'Glow at the sun (drawn sky)', 'uGlow', () => weather.current.sky.glow)

  folder = 'Sun or moon'
  toggle('SUN', 'On', () => sun.visible, (visible) => { sun.visible = visible })
  number('SUN_BRIGHTNESS', 'Brightness', [0, 10, 0.05], () => sun.intensity, (value) => { sun.intensity = value }, { restore: () => { sun.intensity = weather.current.sun.intensity } })
  color('SUN_COLOR', 'Color', () => hex(sun.color), (value) => sun.color.set(value), () => sun.color.set(weather.current.sun.color))
  const toSun = () => _toSun.copy(sky.uniforms.uSun.value as Vector3)
  const angles = ({ x, y, z }: Vector3) => ({ around: round((Math.atan2(x, z) * 180) / Math.PI), height: round((Math.asin(Math.min(1, y)) * 180) / Math.PI) })
  const usualAngles = () => angles(_toSun.set(...weather.current.toSun).normalize())
  const aim = (around: number, height: number) => {
    const [a, h] = [(around * Math.PI) / 180, (height * Math.PI) / 180]
    scene.setSunDirection(Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h))
  }
  number('SUN_AROUND', 'Direction (degrees)', [-180, 180, 1], () => angles(toSun()).around, (value) => aim(value, angles(toSun()).height),
    { restore: () => aim(usualAngles().around, angles(toSun()).height) })
  number('SUN_HEIGHT', 'Height (degrees)', [3, 89, 1], () => angles(toSun()).height, (value) => aim(angles(toSun()).around, value),
    { restore: () => aim(angles(toSun()).around, usualAngles().height) })

  folder = 'Light in the shade'
  number('SHADE_BRIGHTNESS', 'Brightness', [0, 5, 0.01], () => hemi.intensity, (value) => { hemi.intensity = value }, { restore: () => { hemi.intensity = weather.current.ambient.intensity } })
  color('SHADE_SKY', 'From above', () => hex(hemi.color), (value) => hemi.color.set(value), () => hemi.color.set(weather.current.ambient.sky))
  color('SHADE_GROUND', 'From below', () => hex(hemi.groundColor), (value) => hemi.groundColor.set(value), () => hemi.groundColor.set(weather.current.ambient.ground))
  number('PHOTO_LIGHT', 'Light of the photo sky', [0, 4, 0.05], () => three.environmentIntensity, (value) => { three.environmentIntensity = value })
  number('BOUNCE_STRENGTH', 'Bounced light', [0, 1, 0.01], () => bounced.strength, (value) => { bounced.strength = value })

  number('PLAYER_LIGHT', 'Extra light on players', [0, 3, 0.05], () => playerLight.value, (value) => { playerLight.value = value }, { restore: () => { playerLight.value = weather.current.isDark ? 0 : 1 } })

  folder = 'Shadow details'
  number('SHADOW_STRENGTH', 'Darkness', [0, 1, 0.01], () => sun.shadow.intensity, (value) => { sun.shadow.intensity = value })
  choice('SHADOW_SIZE', 'Pixels', ['512', '1024', '2048', '4096', '8192'].filter((size) => Number(size) <= gl.capabilities.maxTextureSize),
    () => String(sun.shadow.mapSize.x), (value) => scene.setShadowSize(Number(value)), () => scene.applyGraphics())
  number('SHADOW_DISTANCE', 'Distance (m)', [10, 200, 1], () => shadowCamera.right, (value) => {
    Object.assign(shadowCamera, { left: -value, right: value, top: value, bottom: -value, far: Math.max(SHADOW_DEPTH, value * 3) })
    shadowCamera.updateProjectionMatrix()
  })
  choice('SHADOW_EDGES', 'Edges', Object.keys(SHADOW_EDGES), () => nameOf(SHADOW_EDGES, gl.shadowMap.type), (value) => {
    gl.shadowMap.type = SHADOW_EDGES[value]
    // The kind of edge is part of every shader.
    three.traverse((node) => { for (const material of [(node as Mesh).material ?? []].flat()) material.needsUpdate = true })
  })
  number('SHADOW_BLUR', 'Blur (medium, blurred)', [0, 12, 0.1], () => sun.shadow.radius, (value) => { sun.shadow.radius = value })
  number('SHADOW_BIAS', 'Bias', [-0.01, 0.01, 0.0001], () => sun.shadow.bias, (value) => { sun.shadow.bias = value })
  number('SHADOW_NORMAL_BIAS', 'Bias along the surface', [0, 0.5, 0.005], () => sun.shadow.normalBias, (value) => { sun.shadow.normalBias = value })

  folder = 'Haze'
  const near = () => (fog.near === NO_HAZE ? 0 : fog.near)
  const far = () => (fog.near === NO_HAZE ? 0 : fog.far)
  number('HAZE_START', 'Starts at (m)', [0, 400, 1], near, (value) => { if (fog.near !== NO_HAZE) fog.near = value }, { restore: () => scene.placeHaze() })
  number('HAZE_END', 'Hides all at (m)', [5, 800, 1], far, (value) => { if (fog.near !== NO_HAZE) fog.far = value }, { restore: () => scene.placeHaze() })
  const setHaze = (value: string | number) => {
    fog.color.set(value)
    const { r, g, b } = fog.color.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)
    sky.uniforms.uHaze.value.set(r, g, b)
  }
  color('HAZE_COLOR', 'Color', () => hex(fog.color), setHaze, () => setHaze(weather.current.haze))
  toggle('HAZE', 'On', () => fog.near !== NO_HAZE, (on) => {
    if (on) scene.placeHaze()
    // Changing the haze instead of removing it keeps the shaders as they are.
    else Object.assign(fog, { near: NO_HAZE, far: NO_HAZE * 2 })
  }, () => scene.placeHaze())

  folder = 'Camera and picture'
  number('EXPOSURE', 'Exposure', [0, 4, 0.01], () => gl.toneMappingExposure, (value) => { gl.toneMappingExposure = value })
  choice('TONE_MAPPING', 'Tone mapping', Object.keys(TONES), () => nameOf(TONES, gl.toneMapping), (value) => { gl.toneMapping = TONES[value] })
  number('FIELD_OF_VIEW', 'Field of view (degrees)', [30, 120, 1], () => cam.hipFov, (value) => trySettings({ firstPersonView: value, thirdPersonView: value }))
  number('DRAW_DISTANCE', 'Draws up to (m)', [20, 1500, 5], () => cam.three.far, (value) => {
    cam.three.far = value
    cam.three.updateProjectionMatrix()
  }, { restore: () => {} })
  choice('VIEW', 'Show', VIEWS, () => state.view, (value) => { state.view = value as View })

  folder = 'Helpers'
  toggle('SHOW_HUD', 'Game overlay (HUD)', () => state.showHud, (value) => { state.showHud = value })
  toggle('SHOW_SHADOW_AREA', 'Where shadows are', () => state.showShadowArea, (value) => { state.showShadowArea = value })
  toggle('SHOW_COLLIDERS', 'Collision shapes', () => state.showColliders, (value) => { state.showColliders = value })
  toggle('SHOW_WALKABLE', 'Where bots can walk', () => state.showWalkable, (value) => { state.showWalkable = value })

  folder = 'Game'
  number('TIME', 'Speed (0 = frozen, offline)', [0, 2, 0.05], () => state.timeScale, (value) => { state.timeScale = value })
  toggle('ALL_GUNS', 'All guns, in every mode', () => logic.allGuns, (value) => { logic.allGuns = value })
  toggle('NO_DAMAGE', 'You take no damage', () => state.noDamage, (value) => { state.noDamage = value })

  return options
}

const round = (value: number) => Math.round(value * 10) / 10

/** Anisotropy of every picture on a surface. The game's own values come back with 0. */
function createTextureSharpness() {
  const usual = new WeakMap<Texture, number>()
  return {
    current: 0,
    set({ three }: Scene, value: number) {
      this.current = value
      const textures = new Set<Texture>()
      three.traverse((node) => {
        for (const material of [(node as Mesh).material ?? []].flat()) {
          for (const own of Object.values(material)) if ((own as Texture | null)?.isTexture) textures.add(own as Texture)
        }
      })
      for (const texture of textures) {
        if (!usual.has(texture)) usual.set(texture, texture.anisotropy)
        const wanted = value || usual.get(texture)!
        if (texture.anisotropy === wanted) continue
        texture.anisotropy = wanted
        texture.needsUpdate = true
      }
    },
  }
}
