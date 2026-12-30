import {
  Scene as ThreeScene,
  Color,
  Box3,
  HemisphereLight,
  DirectionalLight,
  Fog,
  Mesh,
  Object3D,
  Group,
  Matrix4,
  Quaternion,
  BufferGeometry,
  Float32BufferAttribute,
  PlaneGeometry,
  MeshStandardMaterial,
  BoxGeometry,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import RAPIER from '@dimforge/rapier3d-compat'
import type { PhysicsSystem } from './PhysicsSystem'
import { pickDrums } from './maps/arenaDrums'
import { loadMap } from './maps'
import { modelsOfMap } from './maps/modelsOfMap'
import { layGround, realisticPart, realisticProp } from './maps/realistic'
import type { RaceTrack } from './maps/layoutTypes'
import { buildRaceTrack } from './maps/raceTrackMesh'
import { groundMaterial, REAL_FOLDER, surface, type Ground } from './maps/realistic/surfaces'
import { Debris } from './particle/Debris'
import { ContactShadows } from './character/ContactShadows'
import { DEFAULT_PLAY_AREA, getMapScene, playAreaOf } from './maps/mapScenes'
import { BouncedLight } from './light/BouncedLight'
import { playerLight } from './light/playerLight'
import { setShadowShift } from './light/shadowContact'
import { CAMERA_FAR } from './Camera'
import { settings, watchSettings } from './settings'
import { Sky } from './Sky'
import { loadPhotoSky } from './weather/photoSky'
import { DEFAULT_CONDITIONS, type Conditions } from './weather/conditions'
import { ColliderBatcher } from './maps/ColliderBatcher'
import { canBatch, PropBatcher } from './maps/PropBatcher'
import { disposeObject } from './maps/disposeObject'
import { bodyOfAsset, isBox, isDrum, isHill } from './maps/propTraits'
import { Surroundings } from './audio/Surroundings'
import { noteDownload } from './setup/downloads'
import { surfaceOfAsset, surfaceOfColor, type Surface } from './audio/surfaces'

/** How far (m) the sun stands from the point the shadows are centred on. */
const SUN_DISTANCE = 76
const SHADOW_HALF_SIZE = 40
const SHADOW_MAP_SIZE = { low: 1024, high: 2048 }
/** Where the haze starts and hides everything (m). Maps with a larger play area get more. */
const FOG = { near: 30, far: 160 }
/** The camera never draws beyond `CAMERA_FAR`, so the haze must end before it. */
const MAX_FOG_FAR = 340
/** How far (m) behind the end of the haze the camera still draws. */
const BEHIND_HAZE = 5
/** How much closer the haze is with the short view distance. */
const NEAR_VIEW = 0.6
const TRUNK_RADIUS = 0.3

const _focus = new Vector3()
const _up = new Vector3(0, 1, 0)
const _bodyRotation = new Quaternion()

/**
 * The visual scene: lights, sky, fog, and the loaded map.
 *
 * `loadMap()` walks every mesh in a .glb and creates a Rapier Trimesh collider
 * for each. Map convention: Y is up, 1 unit = 1 meter.
 */
export class Scene {
  readonly three = new ThreeScene()
  readonly sun = new DirectionalLight()
  readonly hemi = new HemisphereLight()
  readonly sky = new Sky()
  private conditions = DEFAULT_CONDITIONS
  readonly bounced = new BouncedLight(this.three)
  /** Settles once the sky of the current weather can be drawn. */
  skyReady: Promise<void> = Promise.resolve()
  /** How far one sees on this map in clear weather, compared to a map of 60 m. */
  private viewScale = 1
  private readonly sunOffset = new Vector3()
  private readonly sunSpace = new Matrix4()
  private readonly sunSpaceInverse = new Matrix4()
  /** Static colliders of the map, for later cleanup. */
  private mapColliders = new Set<RAPIER.Collider>()
  private surfaces = new Map<number, Surface>()
  /** Decides the background sound at each place on the map. */
  surroundings = new Surroundings()
  /** What most of the current map's ground is made of. */
  groundSurface: Surface = 'grass'
  private propLoader = new GLTFLoader()
  /** How many of the props of the map that is being built are in place. */
  placed = { done: 0, all: 0 }
  private propCache = new Map<string, Promise<Object3D>>()
  private reactiveByCollider = new Map<number, ReactiveTarget>()
  private debris = new Debris()
  private readonly contactShadows = new ContactShadows()
  private reactiveTargets = new Set<ReactiveTarget>()
  /** The props that broke since the map was loaded. */
  private readonly broken = new Map<string, ReactiveTarget>()
  /** False while another computer decides which props break; they are then only pushed around here. */
  breaksProps = true
  /** Fired when a prop breaks, with its `id`. */
  onPropBroken?: (id: string, kind: ReactiveKind) => void
  private dynamicProps: DynamicProp[] = []
  private physics: PhysicsSystem | null = null
  /** Settles once the flat ground looks like what it is made of. */
  private groundDrawn: Promise<void> = Promise.resolve()
  /** Root group for the currently-loaded map, or null when no map is loaded. */
  private activeMapRoot: Group | null = null

  constructor(private readonly gl: WebGLRenderer) {
    this.three.fog = new Fog(0xffffff, FOG.near, FOG.far)
    this.three.add(this.sky.object)

    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 160
    this.sun.shadow.camera.left = -SHADOW_HALF_SIZE
    this.sun.shadow.camera.right = SHADOW_HALF_SIZE
    this.sun.shadow.camera.top = SHADOW_HALF_SIZE
    this.sun.shadow.camera.bottom = -SHADOW_HALF_SIZE
    this.sun.shadow.bias = -0.0001
    // Offsets the lookup along the surface normal, which stops striped shadows.
    // More of either opens a lit gap between things and their shadows.
    this.sun.shadow.normalBias = 0.02
    this.three.add(this.sun)
    this.three.add(this.sun.target)

    this.three.add(this.hemi)
    this.three.add(this.contactShadows.object)
    this.setConditions(DEFAULT_CONDITIONS)
    watchSettings(() => this.applyGraphics())
  }

  applyGraphics() {
    const { shadows, bouncedLight } = settings
    this.bounced.setEnabled(bouncedLight)
    this.sun.castShadow = shadows !== 'off'
    this.setShadowSize(SHADOW_MAP_SIZE[shadows === 'off' ? 'low' : shadows])
    this.placeHaze()
  }

  /** `size` is the number of pixels along each side of the shadow picture. */
  setShadowSize(size: number) {
    const { shadow } = this.sun
    if (shadow.mapSize.x === size) return
    shadow.mapSize.set(size, size)
    // Made again in the new size.
    shadow.map?.dispose()
    shadow.map = null
  }

  /** Move the sun or moon, with its shadows and its place in the sky. */
  setSunDirection(x: number, y: number, z: number) {
    this.sunOffset.set(x, y, z).setLength(SUN_DISTANCE)
    this.sunSpace.lookAt(this.sunOffset, _focus.set(0, 0, 0), _up)
    this.sunSpaceInverse.copy(this.sunSpace).invert()
    this.sky.uniforms.uSun.value.copy(this.sunOffset).normalize()
  }

  /** Call before each picture of the game itself. */
  beforeDraw(camera: PerspectiveCamera) {
    this.bounced.begin()
    this.contactShadows.update(this.three, camera.position)
    // Don't draw what the haze hides anyway.
    const far = settings.endAtHaze ? Math.min(CAMERA_FAR, (this.three.fog as Fog).far + BEHIND_HAZE) : CAMERA_FAR
    if (camera.far === far) return
    camera.far = far
    camera.updateProjectionMatrix()
  }

  /** Change the time of day and the weather. */
  setConditions(conditions: Conditions) {
    const { sun, ambient, toSun, haze } = conditions
    this.conditions = conditions
    this.sun.color.set(sun.color)
    this.sun.intensity = sun.intensity
    this.hemi.color.set(ambient.sky)
    this.hemi.groundColor.set(ambient.ground)
    this.hemi.intensity = ambient.intensity
    playerLight.value = conditions.isDark ? 0 : 1
    this.setSunDirection(...toSun)
    this.sky.setConditions(conditions)
    this.three.fog!.color.set(haze)
    this.skyReady = this.showSky(conditions)
    this.placeHaze()
    this.moveShadows(_focus.set(0, 0, 0))
  }

  /** Swap in the photographed sky and its light, or take them away. */
  private async showSky(conditions: Conditions) {
    if (!conditions.photo) {
      this.sky.setPhoto(null)
      this.three.environment = null
      this.bounced.setLight(conditions)
      return
    }
    try {
      const { picture, light, coarse } = await loadPhotoSky(this.gl, conditions.photo)
      // The weather may have changed meanwhile.
      if (this.conditions !== conditions) return
      this.sky.setPhoto(picture)
      this.three.environment = light
      this.bounced.setLight(conditions, coarse)
    } catch (error) {
      console.warn('[sky] using the drawn sky', error)
      // Without the photograph's light, the shade would be black.
      if (this.conditions !== conditions) return
      const { intensity } = DEFAULT_CONDITIONS.ambient
      this.hemi.intensity = intensity
      this.bounced.setLight({ ...conditions, ambient: { ...conditions.ambient, intensity } })
    }
  }

  add(obj: Object3D) {
    this.three.add(obj)
  }

  remove(obj: Object3D) {
    this.three.remove(obj)
  }

  /**
   * Placeholder map: a flat ground plane plus a few boxes for jumping/strafing.
   * Used until the user drops a real dust.glb into public/assets/maps/.
   */
  addProceduralGround(physics: PhysicsSystem) {
    this.clearMap(physics)
    this.physics = physics
    const root = new Group()
    root.name = 'procedural-ground'
    this.three.add(root)
    this.activeMapRoot = root

    const ground = new Mesh(
      new PlaneGeometry(120, 120, 1, 1),
      new MeshStandardMaterial({ color: 0x6a7a55, roughness: 0.95 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    ground.updateMatrixWorld(true)
    this.registerObjectColliders(ground, physics, 'grass')
    root.add(ground)

    // A few boxes so it's not a featureless plane.
    const boxMat = new MeshStandardMaterial({ color: 0xa39378, roughness: 0.8 })
    const boxes: Array<[number, number, number, number, number, number]> = [
      [8, 0.5, 0, 3, 1, 3],
      [-6, 1, 4, 2, 2, 2],
      [0, 0.25, -10, 6, 0.5, 1.5],
      [4, 1.5, -6, 1.5, 3, 1.5],
    ]
    for (const [x, y, z, sx, sy, sz] of boxes) {
      const b = new Mesh(new BoxGeometry(sx, sy, sz), boxMat)
      b.position.set(x, y, z)
      b.castShadow = true
      b.receiveShadow = true
      b.updateMatrixWorld(true)
      this.registerObjectColliders(b, physics, 'concrete')
      root.add(b)
    }

    // Reactive fallback targets so shooting feedback works even without map assets.
    const crate = new Mesh(new BoxGeometry(1.1, 1.1, 1.1), new MeshStandardMaterial({ color: 0x8b6a3b, roughness: 0.9 }))
    crate.position.set(2, 0.55, -5)
    crate.castShadow = true
    crate.receiveShadow = true
    root.add(crate)
    this.addReactiveTarget(crate, 'crate', 70, physics)

    const barrel = new Mesh(new BoxGeometry(0.9, 1.4, 0.9), new MeshStandardMaterial({ color: 0x565f66, roughness: 0.55, metalness: 0.35 }))
    barrel.position.set(-2, 0.7, -7)
    barrel.castShadow = true
    barrel.receiveShadow = true
    root.add(barrel)
    this.addReactiveTarget(barrel, 'barrel', 110, physics)

    const target = new Mesh(new BoxGeometry(0.7, 0.7, 0.25), new MeshStandardMaterial({ color: 0xecd46e, roughness: 0.8 }))
    target.position.set(0, 1.2, -9)
    target.castShadow = true
    target.receiveShadow = true
    root.add(target)
    this.addReactiveTarget(target, 'target', 40, physics)
  }

  /**
   * Begin authoring a map. Creates a fresh root group + a flat walkable base
   * and returns a `MapBuilder` whose `place(...)` puts Kenney props at world
   * coordinates. Maps live in `src/maps/<id>.ts` and call this once.
   *
   * `groundSize` is the side length of the visual + physics floor plane (m).
   */
  startMap(
    physics: PhysicsSystem,
    name: string,
    opts?: { groundSize?: number; groundColor?: number; noDefaultGround?: boolean; realistic?: Ground | boolean },
  ): MapBuilder {
    // Tear down any previous map first so loadMapById() can be called again.
    this.clearMap(physics)
    this.physics = physics

    this.three.add(this.debris.object)
    if (opts?.realistic) surface('wood').then((wood) => this.debris.setMaterial(wood), () => {})

    const root = new Group()
    root.name = name
    this.three.add(root)
    this.activeMapRoot = root

    let loadedAny = false
    const ground = typeof opts?.realistic === 'object' ? opts.realistic : null
    /** Draw a part of the ground as what it is made of. Until that has loaded, it has its plain colour. */
    const drawGround = (mesh: Mesh) => {
      if (ground) this.groundDrawn = layGround(mesh, ground).catch((error) => console.warn('[map] plain ground', error))
    }

    // Monolithic GLB maps ship their own ground — skip the default plane so the
    // collider doesn't intersect their floor and cause z-fighting / footstep
    // weirdness. The default plane is still useful for Kenney-prop maps where
    // the props don't form a complete ground surface.
    if (!opts?.noDefaultGround) {
      const groundSize = opts?.groundSize ?? 220
      const groundColor = opts?.groundColor ?? 0x6d7c62
      const base = new Mesh(
        new PlaneGeometry(groundSize, groundSize, 1, 1),
        new MeshStandardMaterial({ color: groundColor, roughness: 0.98 }),
      )
      base.rotation.x = -Math.PI / 2
      base.receiveShadow = true
      root.add(base)
      base.updateMatrixWorld(true)
      drawGround(base)
      this.groundSurface = surfaceOfColor(groundColor)
      this.surroundings = new Surroundings(this.groundSurface === 'grass' ? { woods: 0.3 } : {})
      this.registerObjectColliders(base, physics, this.groundSurface)
    } else {
      this.groundSurface = 'concrete'
      // One big model says nothing about what stands where; these are walled yards.
      this.surroundings = new Surroundings({ factory: 0.45 })
    }

    const batcher = new PropBatcher()
    const groundColor = new Color(opts?.groundColor ?? 0x6d7c62)
    const colliders = new ColliderBatcher()

    const place: MapBuilder['place'] = async (url, pos, rotY = 0, scale = 1, reactive, desiredHeight) => {
      const { placed } = this
      placed.all++
      try {
        let o = await this.loadProp(url)
        const real = opts?.realistic && !desiredHeight
          && !isHill(url)
          ? await realisticProp(url, o, scale, { x: pos[0], z: pos[2] }, (model) => this.loadProp(model)) : null
        if (real?.hasOwnShape) o = real.object
        o.position.set(pos[0], pos[1], pos[2])
        o.rotation.y = rotY
        if (desiredHeight && desiredHeight > 0) {
          const h = getHeight(o)
          const hScale = h > 0.01 ? desiredHeight / h : 1
          o.scale.setScalar(scale * hScale)
        } else {
          o.scale.setScalar(scale)
        }
        o.updateMatrixWorld(true)
        const bb = new Box3().setFromObject(o, true)
        if (Number.isFinite(bb.min.y)) {
          o.position.y += pos[1] - bb.min.y
          o.updateMatrixWorld(true)
        }
        this.surroundings.addProp(url, pos[0], pos[2])
        const surface = isHill(url) ? this.groundSurface : surfaceOfAsset(url)
        if (isHill(url) && ground) {
          const meshes: Mesh[] = []
          o.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as Mesh) })
          await Promise.all(meshes.map((mesh) => layGround(mesh, ground)))
        } else if (isHill(url)) {
          o.traverse((node) => {
            if ((node as Mesh).isMesh) (node as Mesh).material = new MeshStandardMaterial({ color: groundColor, roughness: 0.98 })
          })
        }
        const drawn = real?.object ?? o
        if (drawn !== o) {
          drawn.position.copy(o.position)
          drawn.rotation.copy(o.rotation)
          drawn.scale.copy(o.scale)
          drawn.updateMatrixWorld(true)
        }
        const breakable = reactive ?? (opts?.realistic ? (isDrum(url) ? DRUM : isBox(url) ? BOX : undefined) : undefined)
        if (breakable) {
          o = drawn
          root.add(o)
          this.addReactiveTarget(o, breakable.kind, breakable.hp, physics, surface)
        } else {
          const body = bodyOfAsset(url)
          if (body === 'solid') {
            o.traverse((node) => {
              if ((node as Mesh).isMesh) colliders.addMesh(node as Mesh, surface)
            })
          } else if (body === 'trunk') {
            colliders.addMesh(trunkOf(o), surface)
          } else if (body === 'stairs') {
            const slope = slopeOver(o)
            slope.updateMatrixWorld(true)
            colliders.addMesh(slope, surface)
          }
          batcher.add(drawn, url.slice(0, url.lastIndexOf('/')))
        }
        loadedAny = true
      } catch (error) {
        // One missing prop shouldn't stop the rest of the map from loading.
        console.warn('[map] could not place', url, error)
      } finally {
        placed.done++
      }
    }

    /**
     * Load a pre-authored monolithic GLB as the entire map. Collisions match the
     * visual geometry exactly. Its meshes are joined like props are, because such
     * files can hold a thousand of them. Use this for Blender / SketchUp / Sketchfab
     * scenes that already contain the floor, walls, and props as one scene.
     */
    const loadGlb: MapBuilder['loadGlb'] = async (url, glbOpts) => {
      try {
        const sceneRoot = await this.takeModel(url)
        const scale = glbOpts?.scale ?? 1
        const yOffset = glbOpts?.yOffset ?? 0
        sceneRoot.scale.setScalar(scale)
        sceneRoot.position.y += yOffset
        sceneRoot.updateMatrixWorld(true)
        const meshes: Mesh[] = []
        sceneRoot.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh) })
        const swapped = new Set<Mesh>()
        for (const { parts, bounds } of opts?.realistic ? pickDrums(meshes) : []) {
          const drum = new Group().add(await this.loadProp(DRUM_MODEL))
          const own = new Box3().setFromObject(drum, true).getSize(new Vector3())
          const size = bounds.getSize(new Vector3())
          drum.scale.set(size.x / own.x, size.y / own.y, size.z / own.z)
          drum.position.copy(bounds.getCenter(new Vector3())).setY(bounds.min.y)
          root.add(drum)
          this.addReactiveTarget(drum, DRUM.kind, DRUM.hp, physics, 'metal')
          for (const part of parts) {
            swapped.add(part)
            part.removeFromParent()
          }
        }
        for (const mesh of meshes) {
          if (swapped.has(mesh)) continue
          // Where it is, because the origins of such meshes can be anywhere.
          const middle = new Box3().setFromObject(mesh).getCenter(new Vector3())
          colliders.addMesh(mesh, this.groundSurface, middle)
          if (canBatch(mesh) && mesh.children.length === 0) {
            batcher.add(opts?.realistic ? await realisticPart(mesh) : mesh, null, middle)
            mesh.removeFromParent()
          } else {
            mesh.castShadow = true
            mesh.receiveShadow = true
          }
        }
        root.add(sceneRoot)
        loadedAny = true
      } catch (e) {
        console.warn('[map] failed to load GLB', url, e)
      }
    }

    const layTrack: MapBuilder['layTrack'] = async (track) => {
      const looks = opts?.realistic ? await Promise.all([groundMaterial({ surface: 'asphalt', tint: 0xffffff }), surface('paint')]).catch(() => []) : []
      const { object, solid } = buildRaceTrack(track, ...looks)
      root.add(object)
      object.updateMatrixWorld(true)
      for (const mesh of solid) colliders.addMesh(mesh, 'concrete')
      loadedAny = true
    }

    return {
      root,
      physics,
      place,
      layTrack,
      loadGlb,
      addSolid: (object, surface) => {
        object.updateMatrixWorld(true)
        object.traverse((node) => { if ((node as Mesh).isMesh) colliders.addMesh(node as Mesh, surface) })
        batcher.add(object, null)
      },
      finish: () => {
        batcher.flush(root)
        colliders.flush(physics, (collider, surface) => {
          this.mapColliders.add(collider)
          this.surfaces.set(collider.handle, surface)
        })
      },
      didLoadAny: () => loadedAny,
    }
  }

  /**
   * Remove the currently-loaded map (visual + physics) so a different one can
   * be loaded. Safe to call when no map is loaded.
   */
  clearMap(physics: PhysicsSystem) {
    this.bounced.setMap(null)
    // Remove dynamic reactive bodies first (they own Rapier rigid bodies).
    for (const d of this.dynamicProps) {
      try { physics.world.removeRigidBody(d.body) } catch { /* already gone */ }
    }
    this.dynamicProps = []
    // Remove every static map collider we tracked.
    for (const collider of this.mapColliders) {
      try { physics.world.removeCollider(collider, true) } catch { /* already gone */ }
    }
    this.mapColliders.clear()
    this.surfaces.clear()
    this.reactiveTargets.clear()
    this.broken.clear()
    this.reactiveByCollider.clear()
    this.debris.clear()
    if (this.activeMapRoot) {
      this.three.remove(this.activeMapRoot)
      disposeObject(this.activeMapRoot)
      this.activeMapRoot = null
    }
  }

  /**
   * Load a map by id from the registry. Returns true if anything loaded.
   * Callers should fall back to `addProceduralGround()` on false.
   */
  async loadMapById(id: string, physics: PhysicsSystem): Promise<boolean> {
    const mod = await loadMap(id)
    if (!mod) {
      console.warn('[map] unknown id', id)
      return false
    }
    const builder = this.startMap(physics, mod.name, mod.scene)
    await mod.build(builder)
    builder.finish()
    this.setViewDistance(playAreaOf(id))
    const map = getMapScene(id)
    if (map?.realistic && map.bouncedLight !== false) {
      // Its colour is most of what is thrown back.
      await this.groundDrawn
      const moving = new Set([...this.reactiveTargets].map(({ object }) => object))
      this.bounced.setMap({ root: builder.root, playArea: playAreaOf(id), floor: 0, isMoving: (object) => moving.has(object) })
    }
    if (!builder.didLoadAny() && !mod.canBeEmpty) {
      this.clearMap(physics)
      return false
    }
    return true
  }

  /** Push the haze back on maps larger than the default 60 m. */
  private setViewDistance(playArea: number) {
    this.viewScale = Math.max(1, playArea / DEFAULT_PLAY_AREA)
    this.placeHaze()
  }

  /** Put the haze where the map, the weather and the settings want it. */
  placeHaze() {
    const fog = this.three.fog as Fog
    fog.far = Math.min(MAX_FOG_FAR, FOG.far * this.viewScale, this.conditions.view ?? Infinity)
    if (settings.viewDistance === 'near') fog.far *= NEAR_VIEW
    fog.near = this.conditions.view ? fog.far * 0.04 : Math.min(fog.far / 3, FOG.near * this.viewScale)
  }

  surfaceOf(colliderHandle: number): Surface {
    return this.surfaces.get(colliderHandle) ?? 'concrete'
  }

  /** What a character at `position` is standing on. */
  surfaceBelow({ x, y, z }: Vector3): Surface {
    const ray = new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 })
    const hit = this.physics?.world.castRay(
      ray, 3, true, undefined, undefined, undefined, undefined,
      // Skip characters, starting with the one standing here.
      ({ handle }) => this.surfaces.has(handle),
    )
    return hit ? this.surfaceOf(hit.collider.handle) : this.groundSurface
  }

  /** The same on every computer that loaded this map; null if it isn't a prop that can break or move. */
  propIdOf(colliderHandle: number): string | null {
    return this.reactiveByCollider.get(colliderHandle)?.id ?? null
  }

  private propById(id: string): ReactiveTarget | undefined {
    for (const target of this.reactiveTargets) if (target.id === id) return target
    return undefined
  }

  /** A bullet fired on another computer hit a prop. */
  hitProp(id: string, damage: number, point: Vector3, direction: Vector3): BulletReaction {
    const handle = this.propById(id)?.colliders[0]
    if (handle === undefined) return { kind: 'none', destroyed: false }
    this.applyBulletImpulse(handle, point, direction, damage)
    return this.applyBulletHit(handle, damage)
  }

  /** Break a prop that broke on another computer. */
  breakProp(id: string): BulletReaction {
    const target = this.propById(id)
    return target ? this.breakTarget(target) : { kind: 'none', destroyed: false }
  }

  /** What a prop is, its middle, and half its height. */
  propInfo(id: string): { kind: ReactiveKind; center: Vector3; radius: number } | null {
    const target = this.propById(id)
    return target ? { kind: target.kind, center: centerOf(target), radius: getHeight(target.object) / 2 } : null
  }

  get brokenProps(): string[] {
    return [...this.broken.keys()]
  }

  /** Where a broken prop would come back; null if it isn't broken. */
  homeOf(id: string): Vector3 | null {
    return this.broken.get(id)?.home.position ?? null
  }

  /** Put a broken prop back where the map has it, as good as new. */
  restoreProp(id: string) {
    const target = this.broken.get(id)
    if (!target || !this.physics) return
    this.broken.delete(id)
    const { object, home, kind, maxHp, surface } = target
    object.position.copy(home.position)
    object.quaternion.copy(home.quaternion)
    object.visible = true
    this.addReactiveTarget(object, kind, maxHp, this.physics, surface)
  }

  /** Where the props are that moved since the last call. */
  movedProps(): PropPose[] {
    const moved: PropPose[] = []
    for (const { body, reactive } of this.dynamicProps) {
      const { x, y, z } = body.translation()
      const last = reactive.sentAt
      if (last && Math.hypot(x - last[0], y - last[1], z - last[2]) < 0.02) continue
      reactive.sentAt = [x, y, z]
      const r = body.rotation()
      if (last) moved.push([reactive.id, x, y, z, r.x, r.y, r.z, r.w])
    }
    return moved
  }

  placeProps(poses: PropPose[]) {
    for (const [id, x, y, z, rx, ry, rz, rw] of poses) {
      const body = this.propById(id)?.body
      if (!body) continue
      const at = body.translation()
      // Both computers push props around, so small differences sort themselves out.
      if (Math.hypot(x - at.x, y - at.y, z - at.z) < 0.08) continue
      body.setTranslation({ x, y, z }, true)
      body.setRotation({ x: rx, y: ry, z: rz, w: rw }, true)
    }
  }

  applyBulletHit(colliderHandle: number, damage: number): BulletReaction {
    const target = this.reactiveByCollider.get(colliderHandle)
    if (!target || target.destroyed) return { kind: 'none', destroyed: false }
    return this.damageTarget(target, damage)
  }

  /**
   * An explosion: damage and push the props around it. Returns the centres of
   * the barrels it destroyed.
   */
  applyBlast(center: Vector3, radius: number, damageAt: (distance: number) => number): Vector3[] {
    const barrels: Vector3[] = []
    for (const target of [...this.reactiveTargets]) {
      const at = centerOf(target)
      const distance = at.distanceTo(center)
      if (distance > radius) continue
      // Barrels take double, so they set each other off within about 5 m.
      const damage = damageAt(distance) * (target.kind === 'barrel' ? 2 : 1)
      if (this.damageTarget(target, damage).destroyed) {
        if (target.kind === 'barrel') barrels.push(at)
      } else if (target.body) {
        const push = at.sub(center).setY(0).normalize().setY(0.6).multiplyScalar(target.body.mass() * damage * 0.06)
        target.body.applyImpulse(push, true)
      }
    }
    return barrels
  }

  private damageTarget(target: ReactiveTarget, damage: number): BulletReaction {
    target.lastHitDamage = damage
    target.hp -= damage
    if (target.hp > 0 || !this.breaksProps) return { kind: target.kind, destroyed: false }
    const broken = this.breakTarget(target)
    this.onPropBroken?.(target.id, target.kind)
    return broken
  }

  private breakTarget(target: ReactiveTarget): BulletReaction {
    const center = centerOf(target)
    target.destroyed = true
    if (target.kind !== 'barrel') this.breakIntoBoards(target, center)
    target.object.visible = false
    this.reactiveTargets.delete(target)
    this.broken.set(target.id, target)

    if (this.physics) {
      if (target.body) {
        try {
          this.physics.world.removeRigidBody(target.body)
        } catch {
          // already removed
        }
        this.dynamicProps = this.dynamicProps.filter((d) => d.reactive !== target)
        target.body = null
      }
      for (const h of target.colliders) {
        this.reactiveByCollider.delete(h)
        try {
          const c = this.physics.world.getCollider(h)
          this.physics.world.removeCollider(c, true)
        } catch {
          // Collider may already be removed; ignore.
        }
      }
    }
    return { kind: target.kind, destroyed: true, center }
  }

  private breakIntoBoards({ object }: ReactiveTarget, center: Vector3) {
    const turn = object.quaternion.clone()
    object.quaternion.identity()
    const size = new Box3().setFromObject(object, true).getSize(new Vector3())
    object.quaternion.copy(turn)
    object.updateMatrixWorld(true)
    this.debris.burst(object, center, size)
  }

  applyBulletImpulse(colliderHandle: number, hitPoint: Vector3, shotDir: Vector3, damage: number) {
    const target = this.reactiveByCollider.get(colliderHandle)
    if (!target || target.destroyed || !target.body) return
    const dir = shotDir.clone().normalize()
    const impulseMag = Math.max(0.8, damage * 0.12)
    const impulse = { x: dir.x * impulseMag, y: dir.y * impulseMag + 0.08, z: dir.z * impulseMag }
    target.body.applyImpulseAtPoint(
      impulse,
      { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z },
      true,
    )
  }

  /** Sync physics-driven props and keep the shadowed area around `focus`. */
  update(focus: Vector3, dt: number) {
    this.sky.update(dt)
    this.debris.update(dt, this.physics)
    for (const d of this.dynamicProps) {
      const t = d.body.translation()
      const r = d.body.rotation()
      _bodyRotation.set(r.x, r.y, r.z, r.w)
      d.object.quaternion.copy(_bodyRotation)
      d.object.position.copy(d.originOffset).applyQuaternion(_bodyRotation)
      d.object.position.x += t.x
      d.object.position.y += t.y
      d.object.position.z += t.z
    }
    this.moveShadows(focus)
  }

  /** Follow `focus` in whole shadow-map texels; smaller moves make edges shimmer. */
  private moveShadows(focus: Vector3) {
    const { camera, mapSize } = this.sun.shadow
    const texel = (camera.right * 2) / mapSize.x
    setShadowShift(this.sunOffset, texel)
    _focus.copy(focus).applyMatrix4(this.sunSpaceInverse)
    _focus.x = Math.round(_focus.x / texel) * texel
    _focus.y = Math.round(_focus.y / texel) * texel
    _focus.applyMatrix4(this.sunSpace)
    this.sun.target.position.copy(_focus)
    this.sun.position.copy(_focus).add(this.sunOffset)
  }

  private addReactiveTarget(object: Object3D, kind: ReactiveKind, hp: number, physics: PhysicsSystem, surface: Surface = 'wood') {
    const dynamic = kind === 'crate' || kind === 'barrel'
    const { x, y, z } = object.position
    const target: ReactiveTarget = {
      id: `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`,
      object,
      kind,
      hp,
      maxHp: hp,
      colliders: [],
      destroyed: false,
      body: null,
      lastHitDamage: 0,
      surface,
      home: { position: object.position.clone(), quaternion: object.quaternion.clone() },
    }
    this.reactiveTargets.add(target)
    object.traverse((node) => { node.castShadow = node.receiveShadow = true })
    if (dynamic) {
      this.registerDynamicReactive(object, physics, target)
    } else {
      this.registerObjectColliders(object, physics, surface, target)
    }
    for (const handle of target.colliders) this.surfaces.set(handle, surface)
  }

  private registerObjectColliders(object: Object3D, physics: PhysicsSystem, surface: Surface, reactive?: ReactiveTarget) {
    object.updateMatrixWorld(true)
    object.traverse((obj) => {
      if (!(obj as Mesh).isMesh) return
      const m = obj as Mesh
      m.castShadow = true
      m.receiveShadow = true
      const geom = m.geometry as BufferGeometry
      const collider = physics.createTrimeshCollider(geom, m.matrixWorld)
      if (!collider) return
      this.mapColliders.add(collider)
      this.surfaces.set(collider.handle, surface)
      if (reactive) {
        reactive.colliders.push(collider.handle)
        this.reactiveByCollider.set(collider.handle, reactive)
      }
    })
  }

  /** A copy of a model, for things that aren't part of the map itself. */
  loadModel(url: string): Promise<Object3D> {
    return this.loadProp(url)
  }

  private async loadProp(url: string): Promise<Object3D> {
    return (await this.fetchModel(url)).clone(true)
  }

  /** Load a model, or get the one that was loaded before. */
  private fetchModel(url: string): Promise<Object3D> {
    let template = this.propCache.get(url)
    if (!template) {
      template = this.propLoader.loadAsync(url, noteDownload(url)).then((gltf) => gltf.scene)
      // Let a failed download be tried again.
      template.catch(() => this.propCache.delete(url))
      this.propCache.set(url, template)
    }
    return template
  }

  /** A model that is used once, so it isn't kept. */
  private takeModel(url: string): Promise<Object3D> {
    const model = this.fetchModel(url)
    this.propCache.delete(url)
    return model
  }

  /** Download a map's models ahead of time. Building the map then finds them ready. */
  async preloadMap(id: string) {
    const urls = await modelsOfMap(id)
    await Promise.allSettled(urls.map((url) => this.fetchModel(url)))
  }

  private registerDynamicReactive(object: Object3D, physics: PhysicsSystem, reactive: ReactiveTarget) {
    // Measure without rotation; a rotated prop's world box would be too large.
    const q = object.quaternion.clone()
    object.quaternion.identity()
    object.updateMatrixWorld(true)
    const bbox = new Box3().setFromObject(object, true)
    const size = bbox.getSize(new Vector3())
    const originOffset = object.position.clone().sub(bbox.getCenter(new Vector3()))
    object.quaternion.copy(q)
    const hx = Math.max(0.12, size.x * 0.5)
    const hy = Math.max(0.12, size.y * 0.5)
    const hz = Math.max(0.12, size.z * 0.5)
    const center = object.position.clone().sub(originOffset.clone().applyQuaternion(q))
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
    const body = physics.world.createRigidBody(bodyDesc)
    body.setLinearDamping(1.3)
    body.setAngularDamping(2.0)
    const colliderDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setDensity(35)
      .setFriction(0.8)
      .setRestitution(0.06)
    const collider = physics.world.createCollider(colliderDesc, body)
    reactive.body = body
    reactive.colliders.push(collider.handle)
    this.reactiveByCollider.set(collider.handle, reactive)
    this.dynamicProps.push({ object, body, reactive, originOffset })
  }
}

/** Realistic drums carry a danger sign, so they had better explode. */
const DRUM = { kind: 'barrel', hp: 60 } as const
const DRUM_MODEL = `${REAL_FOLDER}barrel-red.glb`
/** Boxes look like the crates that break, so they do too. */
const BOX = { kind: 'crate', hp: 70 } as const

/** The solid part of a tree: a thin upright box where the trunk is. */
function trunkOf(tree: Object3D): Mesh {
  const { min, max } = new Box3().setFromObject(tree, true)
  const trunk = new Mesh(new BoxGeometry(TRUNK_RADIUS * 2, max.y - min.y, TRUNK_RADIUS * 2))
  trunk.position.set(tree.position.x, (min.y + max.y) / 2, tree.position.z)
  trunk.updateMatrixWorld()
  return trunk
}

/** Steps of the stairs model, from which its slope is worked out. */
const STAIR_STEPS = 13
/** How far (m) the rails stick out above the top step. */
const STAIR_RAIL = 0.93

/** A smooth slope through the middle of each step; the front of stairs is their low end, +z. */
function slopeOver(stairs: Object3D): Mesh {
  const { rotation, scale, position } = stairs.clone()
  stairs.rotation.set(0, 0, 0)
  stairs.updateMatrixWorld(true)
  const { min, max } = new Box3().setFromObject(stairs, true)
  stairs.rotation.copy(rotation)
  stairs.updateMatrixWorld(true)

  const x = (max.x - min.x) / 2 / scale.x
  const z = (max.z - min.z) / 2 / scale.x
  const top = (max.y - min.y) / scale.x - STAIR_RAIL
  const tread = (z * 2) / STAIR_STEPS
  const [front, back] = [z + tread / 2, -z]
  // Seen from the side: up the slope, over the last half step, and down the back.
  const side: [number, number][] = [[front, 0], [back + tread / 2, top], [back, top], [back, 0]]
  const points: number[] = []
  for (const sign of [-1, 1]) for (const [pz, py] of side) points.push(x * sign, py, pz)
  const indices = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    indices.push(i, i + 4, next + 4, i, next + 4, next)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setIndex(indices)
  const slope = new Mesh(geometry)
  slope.position.copy(position)
  slope.rotation.copy(rotation)
  slope.scale.copy(scale)
  return slope
}

export type ReactiveKind = 'crate' | 'barrel' | 'target'

/**
 * Authoring API handed to each map module's `build(builder)`. Wraps just enough
 * of `Scene` so map files don't need to know about colliders or prop caching.
 */
export interface MapBuilder {
  /** Map root group; map modules can `add` extra meshes here for custom geometry. */
  root: Group
  physics: PhysicsSystem
  /**
   * Place a Kenney GLB at world coords, with optional Y rotation, uniform
   * scale, reactive (destructible) hookup, and a desired height in meters
   * (height overrides scale proportionally so every "house" reads the same
   * size regardless of source units).
   */
  place: (
    url: string,
    pos: [number, number, number],
    rotY?: number,
    scale?: number,
    reactive?: { kind: ReactiveKind; hp: number },
    desiredHeight?: number,
  ) => Promise<void>
  /**
   * Drop a pre-authored monolithic GLB into the map. Per-mesh trimesh colliders
   * are built automatically. Use for Blender / SketchUp scenes you exported as
   * one file (e.g. `my_map.glb`). `scale` / `yOffset` adjust if the source
   * units or pivot are off.
   */
  loadGlb: (url: string, opts?: { scale?: number; yOffset?: number }) => Promise<void>
  /** Add something made in code, already in its place. */
  addSolid: (object: Object3D, surface: Surface) => void
  /** Lay a race track on the flat ground. */
  layTrack: (track: RaceTrack) => Promise<void>
  /** Call once everything is placed, to draw the props and make them solid. */
  finish: () => void
  didLoadAny: () => boolean
}

/** `id`, position and rotation of a prop. */
export type PropPose = [id: string, x: number, y: number, z: number, rx: number, ry: number, rz: number, rw: number]

interface ReactiveTarget {
  /** Made from its place in the map's layout. */
  id: string
  /** Where it was when `movedProps` last looked. */
  sentAt?: [number, number, number]
  object: Object3D
  kind: ReactiveKind
  hp: number
  maxHp: number
  colliders: number[]
  destroyed: boolean
  body: RAPIER.RigidBody | null
  lastHitDamage: number
  surface: Surface
  /** Its place on the map. */
  home: { position: Vector3; quaternion: Quaternion }
}

export interface BulletReaction {
  kind: ReactiveKind | 'none'
  destroyed: boolean
  /** The middle of a destroyed prop. */
  center?: Vector3
}

interface DynamicProp {
  object: Object3D
  body: RAPIER.RigidBody
  reactive: ReactiveTarget
  /** From the body's centre to the model's origin (at its base), unrotated. */
  originOffset: Vector3
}

function centerOf({ body, object }: ReactiveTarget): Vector3 {
  if (!body) return new Box3().setFromObject(object).getCenter(new Vector3())
  const { x, y, z } = body.translation()
  return new Vector3(x, y, z)
}

function getHeight(object: Object3D): number {
  object.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(object, true)
  return Math.max(0.01, bounds.max.y - bounds.min.y)
}
