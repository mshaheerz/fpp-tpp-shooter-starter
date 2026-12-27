import { smooth } from '../common/math'
import type { ScopeView, SightId } from '../weapon/scopes'

const INK = 'rgba(8, 10, 13, 0.92)'
const RED = '#ff3b26'

/** Radius of the picture in the glass, as a part of the screen's height. */
const GLASS: Record<SightId, number> = { rocket: 0.42, x2: 0.4, x3: 0.41, x4: 0.42, x8: 0.45 }

/** The same while the gun is still down. */
const GLASS_AT_REST = 0.04

/** Radius of the glass on the way to the eye, as a part of the screen's height. */
export const scopeCircle = ({ id, progress }: ScopeView) => GLASS_AT_REST * (GLASS[id] / GLASS_AT_REST) ** smooth(progress, 0.1, 1)

/**
 * What one sees with an eye at the scope: the housing around the picture, and
 * the marks in the glass. They appear on the last part of the way there.
 */
export function drawScopeView(ctx: CanvasRenderingContext2D, width: number, height: number, view: ScopeView) {
  const { id, progress } = view
  const shown = smooth(progress, 0.5, 0.95)
  if (shown <= 0) return
  const cx = width / 2
  const cy = height / 2
  const radius = height * scopeCircle(view)

  ctx.save()
  ctx.globalAlpha = shown
  drawHousing(ctx, width, height, cx, cy, radius, id === 'x8')
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.clip()
  ctx.translate(cx, cy)
  MARKS[id](ctx, radius)
  ctx.restore()
}

function drawHousing(ctx: CanvasRenderingContext2D, width: number, height: number, cx: number, cy: number, radius: number, isSniper: boolean) {
  const surround = new Path2D()
  surround.rect(0, 0, width, height)
  surround.arc(cx, cy, radius, 0, Math.PI * 2, true)
  // A sniper scope fills the eye. The others leave a dim view past the tube.
  ctx.fillStyle = isSniper ? '#050607' : 'rgba(5, 6, 8, 0.86)'
  ctx.fill(surround, 'evenodd')

  const ring = height * (isSniper ? 0.02 : 0.05)
  const metal = ctx.createRadialGradient(cx, cy, radius, cx, cy, radius + ring)
  metal.addColorStop(0, '#050607')
  metal.addColorStop(0.55, '#202429')
  metal.addColorStop(0.8, '#33383f')
  metal.addColorStop(1, '#0b0d0f')
  ctx.strokeStyle = metal
  ctx.lineWidth = ring
  ctx.beginPath()
  ctx.arc(cx, cy, radius + ring / 2, 0, Math.PI * 2)
  ctx.stroke()

  // The picture darkens towards the edge of the glass.
  const shade = ctx.createRadialGradient(cx, cy, radius * 0.8, cx, cy, radius)
  shade.addColorStop(0, 'rgba(5, 6, 8, 0)')
  shade.addColorStop(1, 'rgba(5, 6, 8, 0.85)')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.arc(cx, cy, radius + 1, 0, Math.PI * 2)
  ctx.fill()
}

function line(ctx: CanvasRenderingContext2D, width: number, color: string, ...points: Array<[x1: number, y1: number, x2: number, y2: number]>) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  for (const [x1, y1, x2, y2] of points) {
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
  }
  ctx.stroke()
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, size, 0, Math.PI * 2)
  ctx.fill()
}

/** The marks, drawn around the middle for a picture of radius `r`. Bullets fly straight, so only the middle counts. */
const MARKS: Record<SightId, (ctx: CanvasRenderingContext2D, r: number) => void> = {
  // Brackets around the place where the rocket goes, with a ladder below it.
  rocket(ctx, r) {
    const [far, near] = [r * 0.3, r * 0.2]
    for (const x of [-1, 1]) for (const y of [-1, 1]) line(ctx, 3, RED, [x * far, y * far, x * near, y * far], [x * far, y * far, x * far, y * near])
    line(ctx, 2, INK, [-r * 0.96, 0, -r * 0.36, 0], [r * 0.36, 0, r * 0.96, 0], [0, r * 0.36, 0, r * 0.8])
    for (let i = 0; i < 4; i++) line(ctx, 2, INK, [-r * (0.09 - i * 0.015), r * (0.42 + i * 0.1), r * (0.09 - i * 0.015), r * (0.42 + i * 0.1)])
    dot(ctx, 0, 0, 3, RED)
  },
  // A red dot in a ring, quick to find.
  x2(ctx, r) {
    ctx.strokeStyle = RED
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.11, 0, Math.PI * 2)
    ctx.stroke()
    line(ctx, 2.5, RED, [-r * 0.16, 0, -r * 0.11, 0], [r * 0.11, 0, r * 0.16, 0], [0, r * 0.11, 0, r * 0.16])
    dot(ctx, 0, 0, 3, RED)
  },
  // A red chevron above a short scale.
  x3(ctx, r) {
    line(ctx, 3, RED, [0, 0, -r * 0.05, r * 0.07], [0, 0, r * 0.05, r * 0.07])
    line(ctx, 2, INK, [0, r * 0.12, 0, r * 0.42], [-r * 0.96, 0, -r * 0.24, 0], [r * 0.24, 0, r * 0.96, 0])
    for (const [y, half] of [[0.2, 0.05], [0.29, 0.038], [0.37, 0.026]]) line(ctx, 2, INK, [-r * half, r * y, r * half, r * y])
  },
  // Thick posts that end in fine lines, with a red dot.
  x4(ctx, r) {
    line(ctx, 1.5, INK, [-r * 0.45, 0, -r * 0.03, 0], [r * 0.03, 0, r * 0.45, 0], [0, r * 0.03, 0, r * 0.45], [0, -r * 0.45, 0, -r * 0.03])
    line(ctx, 7, INK, [-r, 0, -r * 0.45, 0], [r * 0.45, 0, r, 0], [0, r * 0.45, 0, r])
    for (let i = 1; i <= 4; i++) line(ctx, 1.5, INK, [-r * 0.03, r * i * 0.09, r * 0.03, r * i * 0.09])
    dot(ctx, 0, 0, 2.5, RED)
  },
  // Fine cross hairs with dots at even distances.
  x8(ctx, r) {
    line(ctx, 1.25, INK, [-r, 0, -r * 0.02, 0], [r * 0.02, 0, r, 0], [0, -r, 0, -r * 0.02], [0, r * 0.02, 0, r])
    line(ctx, 6, INK, [-r, 0, -r * 0.62, 0], [r * 0.62, 0, r, 0], [0, r * 0.62, 0, r], [0, -r, 0, -r * 0.62])
    for (let i = 1; i <= 5; i++) {
      const at = r * i * 0.1
      for (const [x, y] of [[at, 0], [-at, 0], [0, at], [0, -at]]) dot(ctx, x, y, 2.6, INK)
    }
    dot(ctx, 0, 0, 1.6, RED)
  },
}
