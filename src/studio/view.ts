import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { DEFAULT_PLAY_AREA, type MapScene } from '../maps/mapScenes'
import type { RaceTrack } from '../maps/layoutTypes'
import { buildRaceTrack } from '../maps/raceTrackMesh'
import type { Entity } from './entity'
import { castShadows, gltfLoader } from './models'
import { mapFile } from './paths'
import { state } from './state'

/** The 3D view: camera, lights, the map itself, and finding what the mouse points at. */

export const scene = new THREE.Scene()
export const renderer = new THREE.WebGLRenderer({ antialias: true })
export const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
export const controls = new OrbitControls(camera, renderer.domElement)
export const grid = createGrid(DEFAULT_PLAY_AREA)

const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
const sun = new THREE.DirectionalLight(0xfff2d6, 2.2)
const DOWN = new THREE.Vector3(0, -1, 0)
let mapRoot: THREE.Group | null = null
let trackRoot: THREE.Group | null = null

export function initView() {
  const container = document.getElementById('viewport')!
  container.append(renderer.domElement)
  scene.background = new THREE.Color(0x1a1e2a)

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.2

  // The left button selects and places.
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }
  controls.zoomToCursor = true
  // Stay above the ground.
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  frameArea(new THREE.Vector3(), 30)

  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  sun.shadow.normalBias = 0.05
  fitPlayArea(DEFAULT_PLAY_AREA)
  scene.add(sun, new THREE.HemisphereLight(0xbfd7ff, 0x3a3024, 0.9))

  grid.position.y = 0.02
  scene.add(grid)

  const resize = () => {
    const { clientWidth, clientHeight } = container
    camera.aspect = clientWidth / Math.max(1, clientHeight)
    camera.updateProjectionMatrix()
    renderer.setSize(clientWidth, clientHeight)
  }
  resize()
  window.addEventListener('resize', resize)
  renderer.domElement.addEventListener('contextmenu', (event) => event.preventDefault())
  renderer.setAnimationLoop(() => renderer.render(scene, camera))
}

function createGrid(playArea: number) {
  return new THREE.GridHelper(playArea * 2, playArea * 2, 0x5a6275, 0x333a4a)
}

/** Make the grid and the shadows cover the part of the map that is played. */
function fitPlayArea(playArea: number) {
  grid.geometry.dispose()
  grid.geometry = createGrid(playArea).geometry
  sun.position.set(40, 60, 25).multiplyScalar(playArea / DEFAULT_PLAY_AREA)
  const { camera: view } = sun.shadow
  view.near = 1
  view.far = playArea * 3.4
  view.left = view.bottom = -playArea
  view.right = view.top = playArea
  view.updateProjectionMatrix()
}

// ── Camera ──────────────────────────────────────────────────────────────────

/** Look at `center` from the current side, or the usual corner, `distance` away. */
export function frameArea(center: THREE.Vector3, distance: number, direction = new THREE.Vector3(1, 0.8, 1)) {
  controls.target.copy(center)
  camera.position.copy(direction).setLength(distance).add(center)
  controls.update()
}

export function focusOn(entities: Iterable<Entity>) {
  const box = new THREE.Box3()
  for (const entity of entities) box.union(entity.bounds())
  if (box.isEmpty()) return
  const size = box.getSize(new THREE.Vector3()).length()
  const direction = camera.position.clone().sub(controls.target)
  frameArea(box.getCenter(new THREE.Vector3()), Math.max(6, size * 1.5), direction)
}

/** Look straight down, or back from the corner when already doing so. */
export function toggleTopView() {
  const distance = camera.position.distanceTo(controls.target)
  const fromTop = controls.getPolarAngle() < 0.1
  // Slightly off vertical, so the controls keep a sense of north.
  frameArea(controls.target.clone(), distance, fromTop ? undefined : new THREE.Vector3(0, 1, 0.001))
}

// ── The map ─────────────────────────────────────────────────────────────────

/** Load what a map consists of besides its layout. */
export async function loadMapScene(source: MapScene): Promise<THREE.Group> {
  if (source.kind === 'glb') {
    const { scene: model } = await gltfLoader.loadAsync(mapFile(source.file))
    model.scale.setScalar(source.scale)
    castShadows(model)
    return new THREE.Group().add(model)
  }
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(source.groundSize, source.groundSize),
    new THREE.MeshStandardMaterial({ color: source.groundColor, roughness: 0.98 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  return new THREE.Group().add(ground)
}

export function showMapScene(root: THREE.Group, { kind, playArea = DEFAULT_PLAY_AREA }: MapScene) {
  if (mapRoot) {
    mapRoot.removeFromParent()
    mapRoot.traverse(disposeMesh)
  }
  mapRoot = root
  scene.add(root)
  fitPlayArea(playArea)
  root.updateMatrixWorld(true)
  if (kind === 'props') return frameArea(new THREE.Vector3(), playArea)
  const box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())
  frameArea(box.getCenter(new THREE.Vector3()).setY(0), Math.max(size.x, size.z, 20))
}

/** Show a map's race track, or none. */
export function setRaceTrack(track: RaceTrack | undefined) {
  state.raceTrack = track
  trackRoot?.removeFromParent()
  trackRoot?.traverse(disposeMesh)
  trackRoot = track ? buildRaceTrack(track).object : null
  if (trackRoot) scene.add(trackRoot)
}

function disposeMesh(object: THREE.Object3D) {
  if (!(object instanceof THREE.Mesh)) return
  object.geometry.dispose()
  for (const material of [object.material].flat() as THREE.Material[]) {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) value.dispose()
    }
    material.dispose()
  }
}

// ── Picking ─────────────────────────────────────────────────────────────────

function aim(event: MouseEvent) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  )
  camera.updateMatrixWorld()
  raycaster.near = 0
  raycaster.far = Infinity
  raycaster.setFromCamera(pointer, camera)
}

export function entityAt(event: MouseEvent): Entity | null {
  aim(event)
  const [hit] = raycaster.intersectObjects(state.entities.map(({ root }) => root))
  let object: THREE.Object3D | null = hit?.object ?? null
  while (object && !object.userData.entity) object = object.parent
  // Don't pick things through the walls of the map.
  if (object && mapRoot && !(hit.object instanceof THREE.Sprite)) {
    const [wall] = raycaster.intersectObject(mapRoot)
    if (wall && wall.distance < hit.distance - 0.5) return null
  }
  return object?.userData.entity ?? null
}

/** Where the mouse ray crosses the horizontal plane at height `y`. */
export function pointOnPlane(event: MouseEvent, y: number): THREE.Vector3 | null {
  aim(event)
  return raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3())
}

/** What entities can stand on: the map and the props, except `ignore`. */
function surfaces(ignore?: ReadonlySet<Entity>): THREE.Object3D[] {
  const objects = state.entities
    .filter((entity) => entity.data.kind === 'prop' && !ignore?.has(entity))
    .map(({ visual }) => visual)
  if (mapRoot) objects.push(mapRoot)
  return objects
}

/** Height of the first surface at or below `fromY`, or null if there is none. */
export function floorBelow(x: number, z: number, fromY: number, ignore?: ReadonlySet<Entity>): number | null {
  raycaster.near = 0
  raycaster.far = Infinity
  raycaster.set(new THREE.Vector3(x, fromY, z), DOWN)
  return raycaster.intersectObjects(surfaces(ignore))[0]?.point.y ?? null
}

export function snapped(value: number): number {
  return state.snap > 0 ? Math.round(value / state.snap) * state.snap : value
}

/** The snapped spot on the floor under the mouse. */
export function placementPoint(event: MouseEvent): THREE.Vector3 | null {
  aim(event)
  const [hit] = raycaster.intersectObjects(surfaces())
  let point: THREE.Vector3 | null = hit?.point ?? null
  if (hit?.face) {
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
    // Pointing at a wall means the floor in front of it.
    if (normal.y < 0.5) point = hit.point.clone().addScaledVector(normal, 0.3)
  }
  point ??= pointOnPlane(event, 0)
  if (!point) return null
  const x = snapped(point.x)
  const z = snapped(point.z)
  return new THREE.Vector3(x, floorBelow(x, z, point.y + 0.5) ?? Math.max(0, point.y), z)
}

/** Whether the entity is inside a rectangle on screen. */
export function isInScreenRect({ data }: Entity, rect: DOMRect): boolean {
  const canvas = renderer.domElement.getBoundingClientRect()
  const point = new THREE.Vector3(data.x, data.y, data.z).project(camera)
  if (point.z > 1) return false
  const x = canvas.left + ((point.x + 1) / 2) * canvas.width
  const y = canvas.top + ((1 - point.y) / 2) * canvas.height
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}
