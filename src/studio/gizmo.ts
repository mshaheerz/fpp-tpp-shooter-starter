import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { Entity, EntityData } from './entity'
import { commit } from './history'
import { refresh } from './refresh'
import { state, type TransformMode } from './state'
import { camera, controls, renderer, scene } from './view'

const MIN_SCALE = 0.05
const ROTATION_STEP = Math.PI / 12

/**
 * The arrows and rings around the selection. They move an empty object in the
 * middle of the selection, and its changes are applied to every entity, so one
 * and many entities work the same.
 */
const pivot = new THREE.Object3D()
const gizmo = new TransformControls(camera, renderer.domElement)
let dragging = false
let startPosition = new THREE.Vector3()
let startData = new Map<Entity, EntityData>()

export const isGizmoDragging = () => dragging

export function initGizmo() {
  gizmo.setSize(0.8)
  scene.add(pivot, gizmo.getHelper())
  removeCentreHandle()
  gizmo.addEventListener('dragging-changed', ({ value }) => {
    dragging = Boolean(value)
    controls.enabled = !dragging
    if (dragging) {
      startPosition = pivot.position.clone()
      startData = new Map([...state.selection].map((entity) => [entity, { ...entity.data }]))
    } else {
      commit()
      updateGizmo()
    }
  })
  gizmo.addEventListener('objectChange', applyDrag)
}

/**
 * The centre handle covers the entity and would drag it off the floor. Without
 * it, dragging there moves the entity along the floor, like anywhere else on it.
 */
function removeCentreHandle() {
  gizmo.getHelper().traverse((object) => {
    const { gizmo: shown, picker } = object as Partial<Record<'gizmo' | 'picker', Record<TransformMode, THREE.Object3D>>>
    for (const handles of [shown?.translate, picker?.translate]) {
      handles?.remove(...handles.children.filter(({ name }) => name === 'XYZ'))
    }
  })
}

export function setTransformMode(mode: TransformMode) {
  state.transformMode = mode
  refresh()
}

/** Put the gizmo on the selection. */
export function updateGizmo() {
  if (dragging) return
  const { transformMode: mode, snap } = state
  const entities = [...state.selection]
  const usable = !state.tool && (mode === 'scale' ? entities.some(({ data }) => data.kind === 'prop') : entities.length > 0)
  if (!usable) {
    gizmo.detach()
    return
  }
  pivot.position.set(0, 0, 0)
  for (const { root } of entities) pivot.position.add(root.position)
  pivot.position.divideScalar(entities.length)
  pivot.quaternion.identity()
  pivot.scale.setScalar(1)

  gizmo.setMode(mode)
  gizmo.setTranslationSnap(snap || null)
  gizmo.setRotationSnap(snap ? ROTATION_STEP : null)
  // Things only turn around the vertical axis.
  gizmo.showX = gizmo.showZ = mode !== 'rotate'
  gizmo.attach(pivot)
}

function applyDrag() {
  if (!dragging) return
  const moved = pivot.position.clone().sub(startPosition)
  // Not `rotation.y`: Euler angles flip past 90 degrees.
  const turn = 2 * Math.atan2(pivot.quaternion.y, pivot.quaternion.w)
  // Whichever handle is dragged, the size changes evenly.
  const factor = pivot.scale.toArray().reduce((a, b) => (Math.abs(b - 1) > Math.abs(a - 1) ? b : a))
  const scale = Math.max(MIN_SCALE, factor)

  for (const [entity, start] of startData) {
    const offset = new THREE.Vector3(start.x, start.y, start.z).sub(startPosition)
    offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn)
    offset.x *= scale
    offset.z *= scale
    const { x, y, z } = offset.add(startPosition).add(moved)
    entity.update({
      x, y, z,
      rotY: THREE.MathUtils.euclideanModulo(start.rotY + turn, Math.PI * 2),
      scale: start.kind === 'prop' ? Math.max(MIN_SCALE, start.scale * scale) : start.scale,
    })
  }
  refresh()
}
