import {
  AlwaysStencilFunc, CircleGeometry, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, NotEqualStencilFunc, Quaternion,
  ReplaceStencilOp, Vector3, type Material, type Object3D, type PerspectiveCamera,
} from 'three'
import { findBoneByAnySuffix } from '../character/rigHelpers'
import { smooth } from '../common/math'
import type { ScopeView } from './scopes'
import { scopeCircle } from '../ui/scopeView'

/** Marks where the glass is on the screen, without a color of its own. */
const openGlass = new MeshBasicMaterial({
  colorWrite: false, depthWrite: false, depthTest: false, side: DoubleSide,
  stencilWrite: true, stencilRef: 1, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp,
})
const disc = new CircleGeometry(1, 40).rotateY(-Math.PI / 2)

/** How a scope sits in front of an eye that looks through it: its +X goes away from the camera. */
const LEVEL = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, -1), new Vector3(0, 1, 0), new Vector3(1, 0, 0)))

const _lens = new Matrix4()
const _toCamera = new Matrix4()
const _move = new Matrix4()
const _back = new Matrix4()
const _from = new Vector3()
const _at = new Vector3()
const _size = new Vector3()
const _turnedFrom = new Quaternion()
const _turned = new Quaternion()
const _one = new Vector3(1, 1, 1)
/** Closer (m) than this the camera would cut the scope off. */
const CLOSEST = 0.08

/**
 * Brings the gun up to the eye. Arms, body and gun move as one, only for the
 * picture, so that the glass of the scope ends up in the middle of the screen
 * and grows there. What is behind the gun is seen through the glass.
 */
export class ScopeRaise {
  private readonly hole = new Mesh(disc, openGlass)
  private readonly position = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly size = new Vector3()
  private readonly touched: Mesh[] = []
  private raised: Object3D | null = null
  private neck: Object3D | null = null
  private readonly neckPosition = new Vector3()
  private readonly neckSize = new Vector3()

  constructor() {
    // Before everything that must not cover the glass.
    this.hole.renderOrder = -1000
    this.hole.frustumCulled = false
  }

  /** For getting its shader ready before the first use. */
  get mark(): Object3D {
    return this.hole
  }

  /**
   * Get `body` out of the view for the next picture, and with a `view` move it
   * with the `gun` in its hands. Call `lower` after drawing.
   */
  raise(body: Object3D, gun: Object3D | null, camera: PerspectiveCamera, view: ScopeView | null) {
    // The neck is as high as the eyes, or will be, so it goes into the chest.
    this.neck = findBoneByAnySuffix(body, ['Neck'])
    if (this.neck) {
      this.neckPosition.copy(this.neck.position)
      this.neckSize.copy(this.neck.scale)
      this.neck.position.set(0, 0, 0)
      this.neck.scale.setScalar(0.0001)
    }
    this.raised = body
    this.position.copy(body.position)
    this.rotation.copy(body.quaternion)
    this.size.copy(body.scale)

    const lens = view && gun?.getObjectByName('lens')
    if (!lens) return
    body.updateMatrixWorld(true)
    camera.updateMatrixWorld()
    const radius = lens.userData.radius as number

    _toCamera.copy(camera.matrixWorld).invert()
    _lens.multiplyMatrices(_toCamera, lens.matrixWorld).decompose(_from, _turnedFrom, _size)
    const distance = radius / (2 * scopeCircle(view) * Math.tan((camera.fov * Math.PI) / 360))
    const share = smooth(view.progress, 0, 0.6)
    _at.set(0, 0, -distance).lerp(_from, 1 - share)
    _turned.copy(_turnedFrom).slerp(LEVEL, share)

    // From the old place of the glass to the new one, as the camera sees it.
    // Larger and farther away looks the same.
    const growth = Math.max(1, CLOSEST / distance)
    _move.compose(_at.multiplyScalar(growth), _turned, _size.setScalar(growth)).multiply(_back.compose(_from, _turnedFrom, _one).invert())
    _move.premultiply(camera.matrixWorld).multiply(_toCamera)

    _move.multiply(body.matrixWorld).decompose(body.position, body.quaternion, body.scale)
    body.updateMatrixWorld(true)

    // The glass clears as the gun comes up.
    this.hole.scale.setScalar(radius * Math.max(0.001, smooth(view.progress, 0, 0.35)))
    lens.add(this.hole)
    this.hole.updateMatrixWorld(true)
    body.traverse((node) => {
      const mesh = node as Mesh
      if (!mesh.isMesh || mesh === this.hole) return
      // Others can wear the same materials, so change them only while this body is drawn.
      mesh.onBeforeRender = (_gl, _scene, _camera, _geometry, material) => keepOut(material, true)
      mesh.onAfterRender = (_gl, _scene, _camera, _geometry, material) => keepOut(material, false)
      this.touched.push(mesh)
    })
  }

  lower() {
    if (!this.raised) return
    this.raised.position.copy(this.position)
    this.raised.quaternion.copy(this.rotation)
    this.raised.scale.copy(this.size)
    this.neck?.position.copy(this.neckPosition)
    this.neck?.scale.copy(this.neckSize)
    this.raised.updateMatrixWorld(true)
    this.raised = null
    this.hole.removeFromParent()
    for (const mesh of this.touched) {
      mesh.onBeforeRender = noop
      mesh.onAfterRender = noop
    }
    this.touched.length = 0
  }
}

const noop = () => {}

/** Leave out what is in front of the glass. */
function keepOut(material: Material, on: boolean) {
  material.stencilWrite = on
  material.stencilRef = on ? 1 : 0
  material.stencilFunc = on ? NotEqualStencilFunc : AlwaysStencilFunc
}
