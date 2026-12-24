import { dragSelected, placeAt, select, toggleSelected } from './actions'
import type { Entity, EntityData } from './entity'
import { isGizmoDragging } from './gizmo'
import { commit } from './history'
import { clickTape, movePreview, stretchTape } from './overlays'
import { state } from './state'
import { entityAt, isInScreenRect, placementPoint, pointOnPlane, renderer } from './view'
import type { Vector3 } from 'three'

/** The left mouse button on the map: place, select, drag and box-select. */

/** Moving less than this is still a click. */
const DRAG_DISTANCE = 4

interface Press {
  event: PointerEvent
  entity: Entity | null
  dragging: boolean
  /** When dragging entities: where the drag started, and their old values. */
  from: Vector3 | null
  starts: Map<Entity, EntityData>
}

let press: Press | null = null
let latestMove: PointerEvent | null = null

export function initPointer() {
  const canvas = renderer.domElement
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', (event) => {
    // Picking is slow on large maps, so do it once per frame.
    if (!latestMove) requestAnimationFrame(onMove)
    latestMove = event
  })
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', cancelPress)
  canvas.addEventListener('pointerleave', () => { if (!press) movePreview(null) })
}


function onDown(event: PointerEvent) {
  // Clicking the map should end typing in a field.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (event.button !== 0 || isGizmoDragging()) return

  if (state.tool) {
    const point = placementPoint(event)
    if (!point) return
    if (state.tool === 'measure') clickTape(point)
    else placeAt(point)
    return
  }

  const entity = entityAt(event)
  const isExtending = event.shiftKey
  if (entity && isExtending) return toggleSelected(entity)
  if (entity && !state.selection.has(entity)) select([entity])
  renderer.domElement.setPointerCapture(event.pointerId)
  press = {
    event,
    entity,
    dragging: false,
    from: entity && pointOnPlane(event, entity.data.y),
    starts: new Map([...state.selection].map((selected) => [selected, { ...selected.data }])),
  }
  // Snap the entity under the mouse, not another one of the selection.
  if (entity) press.starts = new Map([[entity, { ...entity.data }], ...press.starts])
}

function onMove() {
  const event = latestMove!
  latestMove = null
  if (isGizmoDragging()) return

  if (state.tool) {
    const point = placementPoint(event)
    movePreview(point)
    if (point && state.tool === 'measure') stretchTape(point)
    renderer.domElement.style.cursor = 'crosshair'
    return
  }
  movePreview(null)
  if (!press) {
    // No picking while the camera is being moved.
    if (!event.buttons) renderer.domElement.style.cursor = entityAt(event) ? 'pointer' : 'default'
    return
  }

  const { clientX, clientY } = press.event
  press.dragging ||= Math.hypot(event.clientX - clientX, event.clientY - clientY) > DRAG_DISTANCE
  if (!press.dragging) return
  if (press.entity) {
    const to = pointOnPlane(event, press.entity.data.y)
    if (press.from && to) dragSelected(press.starts, to.x - press.from.x, to.z - press.from.z)
  } else {
    showBox(boxTo(event))
  }
}

function onUp(event: PointerEvent) {
  if (!press || event.button !== 0) return
  const { entity, dragging } = press
  if (entity) {
    if (dragging) commit()
    else if (state.selection.size > 1) select([entity])
  } else {
    const inside = dragging ? state.entities.filter((candidate) => isInScreenRect(candidate, boxTo(event))) : []
    if (event.shiftKey) select([...state.selection, ...inside])
    else select(inside)
  }
  press = null
  showBox(null)
}

/** Stop a drag and put everything back. */
export function cancelPress() {
  for (const [entity, start] of press?.dragging ? press.starts : []) entity.restore(start)
  press = null
  showBox(null)
}

function boxTo(event: PointerEvent): DOMRect {
  const { clientX, clientY } = press!.event
  return new DOMRect(
    Math.min(clientX, event.clientX),
    Math.min(clientY, event.clientY),
    Math.abs(event.clientX - clientX),
    Math.abs(event.clientY - clientY),
  )
}

function showBox(rect: DOMRect | null) {
  const box = document.getElementById('select-box')!
  box.classList.toggle('hidden', !rect)
  if (!rect) return
  Object.assign(box.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` })
}
