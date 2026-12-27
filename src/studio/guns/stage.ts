import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { FOV_ADS, FOV_HIP, NEAR } from '../../Camera'
import { getCharacterDefinition } from '../../character/characterRegistry'
import { ThirdPersonCharacter } from '../../character/ThirdPersonCharacter'
import { PhysicsSystem } from '../../PhysicsSystem'
import { FirstPersonGun, type GunMotion } from '../../weapon/FirstPersonGun'
import { WEAPONS, type WeaponId } from '../../weapon/WeaponData'
import { WeaponRenderer } from '../../weapon/WeaponRenderer'

export type View = 'eyes' | 'sights' | 'outside' | 'aiming'

const STANDING = 0.9
const STILL = new THREE.Vector3()
const PLACE = new THREE.Vector3(0, STANDING, 0)

/** A soldier with a gun, held by the same code as in the game. */
export class Stage {
  view: View = 'eyes'
  gun: WeaponId = 'ak47'
  /** Look at the hands in first person from any side. */
  around = false

  private readonly renderer = new THREE.WebGLRenderer({ antialias: true })
  private readonly scene = new THREE.Scene()
  private readonly eye = new THREE.PerspectiveCamera(FOV_HIP, 1, NEAR, 100)
  private readonly free = new THREE.PerspectiveCamera(40, 1, NEAR, 100)
  private readonly controls = new OrbitControls(this.free, this.renderer.domElement)
  private readonly weapons = new WeaponRenderer()
  private readonly firstPersonGun = new FirstPersonGun()
  private aim = 0
  private last = 0

  static async create(container: HTMLElement): Promise<Stage> {
    const physics = await PhysicsSystem.init()
    physics.createTrimesh(new Float32Array([-20, 0, -20, -20, 0, 20, 20, 0, 20, 20, 0, -20]), new Uint32Array([0, 1, 2, 0, 2, 3]))
    physics.step(1 / 60)
    return new Stage(container, new ThirdPersonCharacter(physics))
  }

  private constructor(container: HTMLElement, private readonly soldier: ThirdPersonCharacter) {
    const { renderer, scene } = this
    container.append(renderer.domElement)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    scene.background = new THREE.Color(0x8fa6bd)
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.35
    const sun = new THREE.DirectionalLight(0xfff2d6, 2.4)
    sun.position.set(3, 5, 2)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.normalBias = 0.02
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6b7168, roughness: 1 }))
    floor.receiveShadow = true
    scene.add(sun, floor, new THREE.GridHelper(40, 40, 0x565c55, 0x565c55), soldier.object)

    const resize = () => {
      const { clientWidth, clientHeight } = container
      for (const camera of [this.eye, this.free]) {
        camera.aspect = clientWidth / Math.max(1, clientHeight)
        camera.updateProjectionMatrix()
      }
      renderer.setSize(clientWidth, clientHeight)
    }
    resize()
    window.addEventListener('resize', resize)
    renderer.setAnimationLoop((now) => this.draw(now))
  }

  async setSoldier(id: string) {
    await this.soldier.load(getCharacterDefinition(id))
    await this.setGun(this.gun)
  }

  async setGun(id: WeaponId) {
    this.gun = id
    this.weapons.setScope('sniper', 'x8')
    this.soldier.useAnimationSet(WEAPONS[id].stance)
    await this.weapons.equip(id, this.soldier.rightHand)
  }

  /** Put the free view where it shows the hands well. */
  frame() {
    const isClose = this.view === 'eyes' || this.view === 'sights'
    this.controls.target.set(0.1, isClose ? 1.5 : 1.25, isClose ? -0.4 : -0.1)
    this.free.position.set(isClose ? -0.7 : 1.3, isClose ? 1.75 : 1.5, isClose ? -0.9 : -1.7)
    this.controls.update()
  }

  private draw(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const { soldier, eye, view } = this
    const inHead = view === 'eyes' || view === 'sights'
    const pose = WEAPONS[this.gun].stance === 'pistol' ? 'pistol_idle' : 'aim_idle'
    soldier.animator.setArmPose(inHead || view === 'aiming' ? pose : null)
    soldier.update(PLACE, STILL, true, false, 0, dt, undefined, STANDING)
    soldier.applySpineAim(0)
    soldier.setHeadVisible(!inHead)
    soldier.object.updateMatrixWorld(true)

    this.aim += (Number(view === 'sights') - this.aim) * Math.min(1, 10 * dt)
    soldier.getHeadWorldPosition(eye.position)
    eye.fov = THREE.MathUtils.lerp(FOV_HIP, FOV_ADS, this.aim)
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    const motion: GunMotion = { aim: this.aim, yaw: 0, pitch: 0, speed: 0, running: false, drawn: 1, reload: null }
    const held = this.weapons.getCurrentId()
    soldier.holdWeapon(this.weapons.getCurrentObject(), held, inHead ? this.firstPersonGun.place(held, eye, motion, dt) : null)

    const isFree = !inHead || this.around
    this.controls.enabled = isFree
    this.renderer.render(this.scene, isFree ? this.free : eye)
  }
}
