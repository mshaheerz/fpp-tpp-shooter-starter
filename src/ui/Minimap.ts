import type { Vector3 } from 'three'
import type { Circle } from '../modes/SafeZone'
import { clamp } from '../common/math'

export interface MinimapFrame {
  position: Vector3
  /** Direction the camera faces. */
  yaw: number
  /** The safe zone now and next, in a battleground. */
  circles?: { current: Circle; next: Circle }
  /** Cars to drive. */
  vehicles: Vector3[]
  /** Others on the player's side. */
  mates?: Vector3[]
}

const NAVY = 'rgba(12, 23, 25, 0.85)'
const WHITE = '#eef5f3'
const GLOW = '#3fe6c0'
const ORANGE = '#ff6b2c'
const RED = '#f2483d'
const BLUE = '#5fb4ff'
const GREEN = '#7fe08a'
/** Seconds that someone who fired stays on the map. */
const SHOT_TIME = 2
/** Metres from the middle to the edge of the round map: a share of the play area. */
const RANGE = { share: 0.42, min: 26, max: 75 }
const LETTERS: Array<[letter: string, turn: number]> = [['N', 0], ['E', 0.5], ['S', 1], ['W', 1.5]]

/** A map that turns with the player, with a compass around it, and a full one. */
export class Minimap {
  private picture: HTMLCanvasElement | null = null
  private halfExtent = 60
  private shots = new Map<string, { x: number; z: number; age: number }>()

  constructor(private readonly font: (size: number) => string) {}

  setMap(picture: HTMLCanvasElement, halfExtent: number) {
    this.picture = picture
    this.halfExtent = halfExtent
    this.shots.clear()
  }

  /** Show for a moment where someone fired. */
  noteShot(id: string, { x, z }: Vector3) {
    this.shots.set(id, { x, z, age: 0 })
  }

  clear() {
    this.shots.clear()
  }

  update(dt: number) {
    for (const [id, shot] of this.shots) {
      shot.age += dt
      if (shot.age >= SHOT_TIME) this.shots.delete(id)
    }
  }

  /** The map that turns, centred on `cx`, `cy`: round, or a square whose sides are `radius` from there. */
  draw(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, frame: MinimapFrame, isSquare = false) {
    const { position, yaw } = frame
    const scale = radius / clamp(this.halfExtent * RANGE.share, RANGE.min, RANGE.max)
    ctx.save()
    const outline = () => {
      ctx.beginPath()
      if (isSquare) ctx.rect(-radius, -radius, radius * 2, radius * 2)
      else ctx.arc(0, 0, radius, 0, Math.PI * 2)
    }
    ctx.translate(cx, cy)
    outline()
    ctx.fillStyle = NAVY
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.rotate(yaw)
    ctx.scale(scale, scale)
    ctx.translate(-position.x, -position.z)
    this.drawWorld(ctx, 1 / scale, frame)
    ctx.restore()

    outline()
    ctx.lineWidth = isSquare ? 3 : 5
    ctx.strokeStyle = isSquare ? 'rgba(238, 245, 243, 0.55)' : NAVY
    ctx.stroke()
    this.drawPlayer(ctx, 11)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const [letter, turn] of LETTERS) {
      const angle = yaw + turn * Math.PI
      // Out to the edge, whatever its shape.
      const reach = isSquare ? radius / Math.max(Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle))) : radius
      const x = Math.sin(angle) * reach
      const y = -Math.cos(angle) * reach
      ctx.fillStyle = NAVY
      ctx.beginPath()
      ctx.arc(x, y, letter === 'N' ? 13 : 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = this.font(letter === 'N' ? 20 : 15)
      ctx.fillStyle = letter === 'N' ? GLOW : WHITE
      ctx.fillText(letter, x, y + 1)
    }
    ctx.restore()
  }

  /** The whole map, north up, in a square of `size` centred on `cx`, `cy`. */
  drawFull(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, frame: MinimapFrame) {
    const { position, yaw } = frame
    const scale = size / (this.halfExtent * 2)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.beginPath()
    ctx.rect(-size / 2, -size / 2, size, size)
    ctx.fillStyle = NAVY
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.scale(scale, scale)
    this.drawWorld(ctx, 1 / scale, frame)
    ctx.translate(position.x, position.z)
    ctx.rotate(-yaw)
    ctx.scale(1 / scale, 1 / scale)
    this.drawPlayer(ctx, 14)
    ctx.restore()
    ctx.lineWidth = 4
    ctx.strokeStyle = WHITE
    ctx.strokeRect(-size / 2, -size / 2, size, size)
    ctx.restore()
  }

  /** Everything on the ground, in metres. `pixel` is the size of a pixel. */
  private drawWorld(ctx: CanvasRenderingContext2D, pixel: number, { circles, vehicles, mates = [] }: MinimapFrame) {
    const { picture, halfExtent } = this
    if (picture) ctx.drawImage(picture, -halfExtent, -halfExtent, halfExtent * 2, halfExtent * 2)
    if (circles) {
      this.drawCircle(ctx, circles.current, ORANGE, 3 * pixel)
      this.drawCircle(ctx, circles.next, WHITE, 2.5 * pixel)
    }
    for (const { x, z } of vehicles) {
      ctx.fillStyle = '#0c1719'
      ctx.fillRect(x - 5.5 * pixel, z - 5.5 * pixel, 11 * pixel, 11 * pixel)
      ctx.fillStyle = BLUE
      ctx.fillRect(x - 3.5 * pixel, z - 3.5 * pixel, 7 * pixel, 7 * pixel)
    }
    for (const { x, z } of mates) {
      ctx.beginPath()
      ctx.arc(x, z, 5.5 * pixel, 0, Math.PI * 2)
      ctx.fillStyle = GREEN
      ctx.fill()
      ctx.lineWidth = 2 * pixel
      ctx.strokeStyle = '#0c1719'
      ctx.stroke()
    }
    const { globalAlpha } = ctx
    for (const { x, z, age } of this.shots.values()) {
      ctx.globalAlpha = globalAlpha * Math.min(1, (1 - age / SHOT_TIME) * 2)
      ctx.beginPath()
      ctx.arc(x, z, 6 * pixel, 0, Math.PI * 2)
      ctx.fillStyle = RED
      ctx.fill()
      ctx.lineWidth = 2 * pixel
      ctx.strokeStyle = WHITE
      ctx.stroke()
    }
    ctx.globalAlpha = globalAlpha
  }

  private drawCircle(ctx: CanvasRenderingContext2D, { center, radius }: Circle, color: string, width: number) {
    if (radius <= 0) return
    ctx.beginPath()
    ctx.arc(center.x, center.z, radius, 0, Math.PI * 2)
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke()
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, size: number) {
    ctx.beginPath()
    ctx.moveTo(0, -size)
    ctx.lineTo(size * 0.75, size * 0.8)
    ctx.lineTo(0, size * 0.4)
    ctx.lineTo(-size * 0.75, size * 0.8)
    ctx.closePath()
    ctx.lineWidth = 3
    ctx.strokeStyle = '#0c1719'
    ctx.stroke()
    ctx.fillStyle = GLOW
    ctx.fill()
  }
}
