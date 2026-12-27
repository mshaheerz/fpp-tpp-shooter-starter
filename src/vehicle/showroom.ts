import {
  ACESFilmicToneMapping, Color, DirectionalLight, Fog, Group, Mesh, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Scene,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CONDITIONS } from '../weather/conditions'
import { loadPhotoSky } from '../weather/photoSky'
import { VEHICLE_KINDS } from './kinds'
import { createVehicleModel } from './vehicleModel'

/**
 * A page to look at the vehicles from all sides, at `/vehicles/` while the
 * development server runs. `?show=tank&color=1&from=2,1,4&at=0,1,0` picks one and a view.
 */

const params = new URLSearchParams(location.search)
const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
gl.setPixelRatio(Math.min(2, devicePixelRatio))
gl.shadowMap.enabled = true
gl.shadowMap.type = PCFSoftShadowMap
gl.toneMapping = ACESFilmicToneMapping
document.body.append(gl.domElement)

const scene = new Scene()
scene.background = new Color(0xb9c0c2)
scene.fog = new Fog(0xb9c0c2, 25, 70)
const sun = new DirectionalLight(0xfff1dc, 3)
sun.position.set(7, 9, 6)
sun.castShadow = true
sun.shadow.mapSize.setScalar(2048)
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 })
sun.shadow.bias = -0.0004
sun.shadow.normalBias = 0.02
const ground = new Mesh(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x77766f, roughness: 0.95 }))
ground.receiveShadow = true
scene.add(sun, ground)
const withPhoto = Object.values(CONDITIONS).find(({ photo }) => photo)
if (withPhoto?.photo) scene.environment = (await loadPhotoSky(gl, withPhoto.photo)).light

const camera = new PerspectiveCamera(38, 1, 0.05, 200)
const numbers = (name: string, otherwise: [number, number, number]) => (params.get(name)?.split(',').map(Number) ?? otherwise) as [number, number, number]
camera.position.set(...numbers('from', [5.2, 2.3, 6.4]))
const controls = new OrbitControls(camera, gl.domElement)
controls.target.set(...numbers('at', [0, 0.85, 0]))
controls.maxPolarAngle = Math.PI / 2 + 0.05

const shown = new Group()
scene.add(shown)
let color = Number(params.get('color') ?? 0)
const nav = document.querySelector('nav')!
const show = (model: string) => {
  const kind = VEHICLE_KINDS.find((one) => one.model === model) ?? VEHICLE_KINDS[0]
  shown.clear()
  shown.add(createVehicleModel(kind, color).object)
  for (const button of nav.querySelectorAll('button')) button.ariaPressed = String(button.dataset.model === kind.model)
}
for (const { name, model } of VEHICLE_KINDS) {
  const button = document.createElement('button')
  button.textContent = name
  button.dataset.model = model
  button.onclick = () => {
    // Again for the next colour.
    color = button.ariaPressed === 'true' ? color + 1 : 0
    show(model)
  }
  nav.append(button)
}
show(params.get('show') ?? 'suv')

const resize = () => {
  gl.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
addEventListener('resize', resize)
resize()
gl.setAnimationLoop(() => {
  controls.update()
  gl.render(scene, camera)
})
Object.assign(window, { __showroom: { show, camera, controls, gl, scene, shown, setColor: (value: number) => { color = value } } })
