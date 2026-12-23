import * as THREE from 'three'
import { defaultScale } from './catalog'
import { createLabel, createMarker, type Entity } from './entity'
import { getRoutes } from './layout'
import { loadModel } from './models'
import { primarySelection, state, toolAsset } from './state'
import { scene } from './view'

/** Helpers drawn over the map: outlines, routes, the placement preview and the tape measure. */

const outlines = new THREE.Group()
const routeLines = new THREE.Group()
const preview = new THREE.Group()
const tape = new THREE.Group()
let previewTool: string | null = null
let tapeStart: THREE.Vector3 | null = null
let tapeDone = false

export function initOverlays() {
  scene.add(outlines, routeLines, preview, tape)
  preview.visible = false
}

function clear(group: THREE.Group) {
  group.traverse((object) => {
    if (object instanceof THREE.Line || object instanceof THREE.Sprite) {
      if (object instanceof THREE.Sprite) object.material.map?.dispose()
      else object.geometry.dispose()
      object.material.dispose()
    }
  })
  group.clear()
}

function line(points: THREE.Vector3[], color: string): THREE.Line {
  return new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }),
  )
}

export function updateOverlays() {
  clear(outlines)
  const main = primarySelection()
  for (const entity of state.selection) {
    outlines.add(new THREE.Box3Helper(entity.bounds(), new THREE.Color(entity === main ? 0xf5c451 : 0x4488ff)))
  }

  clear(routeLines)
  const above = ({ data }: Entity) => new THREE.Vector3(data.x, data.y + 0.3, data.z)
  for (const [id, route] of getRoutes()) {
    route.forEach((waypoint, i) => waypoint.setLabel(`Route ${id} · ${i + 1}`))
    // Enemies walk their route in a loop.
    if (route.length > 1) routeLines.add(line([...route, route[0]].map(above), '#42a5f5'))
  }
  for (const entity of state.entities) {
    if (entity.data.kind === 'playerSpawn') entity.setLabel('Player spawn')
    if (entity.data.kind !== 'enemySpawn') continue
    const { patrolId } = entity.data
    entity.setLabel(patrolId ? `Enemy · route ${patrolId}` : 'Enemy')
  }

  if (state.tool !== previewTool) buildPreview()
  if (state.tool !== 'measure') clearTape()
}

// ── Placement preview ───────────────────────────────────────────────────────

function buildPreview() {
  previewTool = state.tool
  preview.clear()
  preview.visible = false
  const asset = toolAsset()
  if (asset) {
    void loadModel(asset).then(({ template, bounds }) => {
      if (previewTool !== `prop:${asset}`) return
      const scale = defaultScale(asset)
      const model = new THREE.Group().add(template.clone(true))
      model.scale.setScalar(scale)
      model.position.y = -bounds.min.y * scale
      preview.add(model)
    }).catch(() => {})
  } else if (state.tool && state.tool !== 'measure') {
    preview.add(createMarker(state.tool as 'waypoint'))
  }
}

/** Show what a click would place, or hide it with null. */
export function movePreview(point: THREE.Vector3 | null) {
  preview.visible = point !== null
  if (!point) return
  preview.position.copy(point)
  const ring = preview.getObjectByName('ring')
  ring?.removeFromParent()
  if (ring instanceof THREE.Line) ring.geometry.dispose()
  if (!state.scatter.on || !toolAsset()) return
  const circle = new THREE.Path().absarc(0, 0, state.scatter.radius, 0, Math.PI * 2).getPoints(48)
  const newRing = line(circle.map(({ x, y }) => new THREE.Vector3(x, 0.1, y)), '#f5c451')
  newRing.name = 'ring'
  preview.add(newRing)
}

// ── Tape measure ────────────────────────────────────────────────────────────

function clearTape() {
  clear(tape)
  tapeStart = null
  tapeDone = false
}

export function clickTape(point: THREE.Vector3) {
  if (!tapeStart || tapeDone) {
    clearTape()
    tapeStart = point.clone()
  } else {
    stretchTape(point)
    tapeDone = true
  }
}

export function stretchTape(point: THREE.Vector3) {
  if (!tapeStart || tapeDone) return
  clear(tape)
  const label = createLabel(`${tapeStart.distanceTo(point).toFixed(2)} m`, '#f5c451')
  label.position.copy(tapeStart).lerp(point, 0.5).y += 1
  tape.add(line([tapeStart, point.clone()], '#f5c451'), label)
}
