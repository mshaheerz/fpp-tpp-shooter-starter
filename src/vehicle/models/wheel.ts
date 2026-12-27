import { Group, LOD } from 'three'
import { BLACK, Bodywork, CHROME, DARK, look, RUBBER, STEEL, type Corner, type Look } from './Bodywork'

export interface WheelStyle {
  radius: number
  /** Width of the tyre. */
  width: number
  /** Radius of the rim as a share of the wheel's. */
  rim: number
  spokes: number
  /** Two thin bars for each spoke. */
  split?: boolean
  color: Look
  /** Rough blocks for soft ground. */
  blocks?: boolean
  /** A closed steel disc with holes instead of spokes. */
  disc?: boolean
}

/** From this far (m) on, bolts and grooves are too small to be seen. */
const FAR = 45
const TREAD = look(0x161617, 'rubber')
const made = new Map<string, Group>()

/** A wheel that turns around x, with its outer side to the left (+x). */
export function wheel(style: WheelStyle): Group {
  const key = JSON.stringify(style)
  let group = made.get(key)
  if (!group) {
    const lod = new LOD().addLevel(build(style), 0).addLevel(buildFar(style), FAR)
    made.set(key, (group = new Group().add(lod)))
  }
  return group.clone(true)
}

function buildFar({ radius: r, width: w, rim, spokes, split, color, disc }: WheelStyle): Group {
  const work = new Bodywork({ mud: 0.35, height: r })
  const [h, inner] = [w / 2, r * rim]
  work.turned(RUBBER, [[inner, -h * 0.78], [r - 0.02, -h * 0.95], [r, -h * 0.8], [r, h * 0.8], [r - 0.02, h * 0.95], [inner, h * 0.94]], [0, 0, 0], 20)
  work.turned(color, [[inner, h * 0.94], [inner * 0.88, h * 0.7]], [0, 0, 0], 20)
  work.turned(disc ? color : DARK, [[inner * 0.88, h * 0.3], [0, h * 0.3]], [0, 0, 0], 14)
  work.turned(DARK, [[inner, -h * 0.7], [0, -h * 0.7]], [0, 0, 0], 14)
  if (!disc) {
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2
      const [y, z] = [Math.cos(angle) * inner * 0.48, Math.sin(angle) * inner * 0.48]
      work.box(color, [h * 0.62, y, z], [0.03, inner * 0.96, split ? inner * 0.26 : inner * (1.35 / spokes)], { turn: [angle, 0, 0] })
    }
  }
  return work.build()
}

function build({ radius: r, width: w, rim, spokes, split, color, blocks, disc }: WheelStyle): Group {
  const work = new Bodywork({ mud: 0.35, height: r })
  const [h, inner] = [w / 2, r * rim]
  const crown = blocks ? r - 0.018 : r
  const wall: Corner[] = [[inner, -h * 0.78], [inner + 0.02, -h * 0.94], [(inner + r) / 2, -h], [r - 0.035, -h * 0.95], [crown - 0.007, -h * 0.8]]
  // Grooves run around the tread.
  const groove = (at: number): Corner[] => [[crown, at - 0.011], [crown - 0.011, at - 0.008], [crown - 0.011, at + 0.008], [crown, at + 0.011]]
  const tread: Corner[] = blocks ? [] : [-0.42, 0, 0.42].flatMap((at) => groove(at * h))
  work.turned(RUBBER, [...wall, ...tread, ...[...wall].reverse().map(([radius, x]): Corner => [radius, -x])], [0, 0, 0], 30)
  if (blocks) {
    const count = Math.round((r * Math.PI * 2) / 0.115)
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2
      for (const side of [-1, 1]) {
        const at = angle + (side * Math.PI) / count / 2
        const [y, z] = [Math.cos(at) * (r - 0.012), Math.sin(at) * (r - 0.012)]
        work.box(TREAD, [side * h * 0.47, y, z], [h * 0.84, 0.026, 0.062], { turn: [at, 0, 0] })
      }
    }
  }

  // The rim: a barrel with a lip.
  const barrel: Corner[] = [[inner - 0.03, -h * 0.75], [inner - 0.045, 0], [inner - 0.03, h * 0.55], [inner - 0.012, h * 0.78], [inner + 0.012, h * 0.9], [inner + 0.016, h * 0.97], [inner - 0.002, h * 0.97]]
  work.turned(color, barrel, [0, 0, 0], 30)
  work.turned(color, [[inner - 0.002, h * 0.97], [inner - 0.022, h * 0.72], [inner - 0.05, h * 0.2], [inner - 0.05, -h * 0.7]], [0, 0, 0], 30)
  // Brake disc, and the dark behind it.
  work.turned(DARK, [[inner, -h * 0.7], [0, -h * 0.7]], [0, 0, 0], 20)
  work.turned(STEEL, [[inner * 0.74, -h * 0.1], [inner * 0.74, h * 0.02], [0, h * 0.02]], [0, 0, 0], 24)

  const face = h * 0.62
  if (disc) {
    work.turned(color, [[inner - 0.03, h * 0.3], [inner * 0.8, face * 0.62], [inner * 0.5, face * 0.5], [inner * 0.42, face], [0, face]], [0, 0, 0], 24)
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2
      work.rod(DARK, [face * 0.5, Math.cos(angle) * inner * 0.68, Math.sin(angle) * inner * 0.68], [face * 0.585, Math.cos(angle) * inner * 0.68, Math.sin(angle) * inner * 0.68], inner * 0.1, inner * 0.1, 10)
    }
  } else {
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2
      for (const offset of split ? [-0.115, 0.115] : [0]) {
        const at = angle + offset
        const thick = split ? inner * 0.1 : inner * (1.35 / spokes)
        const length = inner * 0.86
        const [y, z] = [Math.cos(at) * (length / 2 + inner * 0.1), Math.sin(at) * (length / 2 + inner * 0.1)]
        work.box(color, [face, y, z], [0.032, length, thick], { cut: 0.009, turn: [at, 0, 0] })
      }
    }
  }
  work.turned(color, [[inner * 0.3, 0], [inner * 0.3, face], [inner * 0.24, face + 0.022], [0, face + 0.024]], [0, 0, 0], 16)
  work.rod(BLACK, [face, 0, 0], [face + 0.032, 0, 0], inner * 0.13, inner * 0.12, 14)
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + 0.3
    const [y, z] = [Math.cos(angle) * inner * 0.21, Math.sin(angle) * inner * 0.21]
    work.rod(CHROME, [face, y, z], [face + 0.034, y, z], 0.011, 0.011, 6)
  }
  return work.build()
}
