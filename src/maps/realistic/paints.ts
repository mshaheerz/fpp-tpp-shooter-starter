import type { SurfaceName } from './surfaces'

/** A surface and its tint. */
export type Paint = [SurfaceName, number]

/** One triangle of a simple model, in metres. */
export interface Facet {
  /** The colour the simple model has there, 0 to 255. */
  color: [number, number, number]
  /** How much it faces up, -1 to 1. */
  up: number
  /** Its lowest and highest point above the ground. */
  bottom: number
  top: number
}

type Painter = (facet: Facet) => Paint

interface Look {
  wall: Paint
  /** The lower or darker walls. */
  other: Paint
  roof: Paint
  trim: Paint
}

const GLASS: Paint = ['glass', 0x54646e]
const PAINT = 0xb4b1a6

/** The colour family of the simple models' flat colours. */
function toneOf([r, g, b]: Facet['color']) {
  const light = Math.max(r, g, b)
  if (g > r + 30 && g > b + 20) return 'green'
  if (b > r + 45 && b > 190) return 'blue'
  if (r > b + 45) return g > 140 ? 'yellow' : 'orange'
  return light > 190 ? 'light' : light > 112 ? 'grey' : light > 98 ? 'dim' : 'dark'
}

const HOUSES: Look[] = [
  { wall: ['brick', 0xd8c6ba], other: ['brick', 0xd8c6ba], roof: ['shingles', 0xb9bcc2], trim: ['paint', PAINT] },
  { wall: ['plaster', 0xe9dcc0], other: ['brick', 0xe8d6c8], roof: ['tiles', 0xc86a42], trim: ['paint', 0x948b7c] },
  { wall: ['siding', 0xd6dbd6], other: ['brick', 0xd8c4b8], roof: ['shingles', 0x9c8f86], trim: ['paint', 0xbab7ac] },
  { wall: ['plaster', 0xd8d8d2], other: ['brick', 0xffffff], roof: ['tiles', 0xa85a3c], trim: ['paint', 0x5d625f] },
  { wall: ['siding', 0xaebcc4], other: ['siding', 0xaebcc4], roof: ['shingles', 0x8e949c], trim: ['paint', 0xbab7ac] },
]

const house = (look: Look): Painter => (facet) => {
  switch (toneOf(facet.color)) {
    // Low greens are the plants in front of the house.
    case 'green': return facet.top < 1.9 ? ['grass', 0x7f9a58] : look.roof
    case 'blue': return GLASS
    case 'orange':
    case 'yellow': return facet.up > 0.7 ? ['dirt', 0xb8a898] : ['brick', 0xe0d0c4]
    case 'light': return look.wall
    case 'grey':
    case 'dim': return look.trim
    default: return ['wood', 0x6b4a36]
  }
}

const WORKS: Look[] = [
  { wall: ['brick', 0xd0bdb0], other: ['sheet', 0x7d8a92], roof: ['gravel', 0x9a9a98], trim: ['concrete', 0xb8b6b0] },
  { wall: ['sheet', 0xe4e6e2], other: ['brick', 0xd8c8c0], roof: ['gravel', 0x8e8e8c], trim: ['rust', 0x7c8386] },
  { wall: ['slabs', 0xf2efe6], other: ['sheet', 0x5f8296], roof: ['gravel', 0xa09c94], trim: ['concrete', 0xa8a6a0] },
]

const works = (look: Look): Painter => (facet) => {
  switch (toneOf(facet.color)) {
    case 'blue': return GLASS
    case 'orange':
    case 'yellow': return ['rust', 0xd89a34]
    case 'light': return look.wall
    case 'grey':
    case 'dim':
      // Curved and sloping roofs are sheet metal.
      if (facet.up > 0.25 && facet.up < 0.985) return ['sheet', 0xa8b0b2]
      return look.trim
    default: return facet.up > 0.9 ? look.roof : look.other
  }
}

const chimney = (body: Paint): Painter => (facet) => {
  const tone = toneOf(facet.color)
  if (tone === 'orange' || tone === 'yellow') return ['plaster', 0xb4402c]
  return tone === 'light' ? ['plaster', 0xe4e0d6] : body
}

const road: Painter = ({ color, up }) => {
  const [r, g, b] = color
  if (up < 0.5) return ['concrete', 0xc8c6c0]
  if (b > r + 15 && g > 110) return ['plaster', 0xd6d4cc]
  return toneOf(color) === 'light' ? ['paving', 0xffffff] : ['asphalt', 0xffffff]
}

/** Wood, except for what isn't brown. */
const wooden = (tint: number, light: Paint = ['sack', 0xd8cfae]): Painter => ({ color }) => {
  const tone = toneOf(color)
  if (tone === 'yellow') return light
  return tone === 'orange' ? ['wood', tint] : ['rust', 0x9aa0a2]
}

const signal: Painter = ({ color }) => {
  const tone = toneOf(color)
  if (tone === 'light') return ['paint', 0xdedcd4]
  return tone === 'orange' || tone === 'yellow' ? ['paint', 0xc4451c] : ['rubber', 0x2c2c2c]
}

const tractor: Painter = ({ color }) => {
  const tone = toneOf(color)
  if (tone === 'orange' || tone === 'yellow') return ['rust', 0xb23a22]
  if (tone === 'light') return Math.max(...color) > 235 && color[2] >= color[0] ? GLASS : ['rust', 0xb9b9b2]
  return tone === 'grey' ? ['rust', 0x8d918f] : ['rubber', 0x2b2a29]
}

const one = (...paint: Paint): Painter => () => paint

/** Houses and factories take turns in how they look; other props are found by name. */
const PAINTERS: [RegExp, Painter[]][] = [
  [/suburban\/.*\/building/, HOUSES.map(house)],
  [/industrial\/.*\/building/, WORKS.map(works)],
  [/chimney-large/, [chimney(['concrete', 0xc4c0b8])]],
  [/chimney/, [chimney(['concrete', 0xa8a49c])]],
  [/roads\/.*\/road-end/, [one('concrete', 0xd0cec8)]],
  [/roads\/.*\/road-/, [road]],
  [/tile-low/, [one('paving', 0xe8e6e0)]],
  [/driveway/, [one('concrete', 0xd8d5ce)]],
  [/suburban\/.*\/fence/, [one('wood', 0xe0c8ac)]],
  [/construction-barrier/, [one('concrete', 0xe0ddd6)]],
  [/construction-/, [signal]],
  [/light-curved/, [one('rust', 0x74787a)]],
  [/structure-metal-roof/, [one('rust', 0xb8aca0)]],
  [/wall-window/, [({ color }) => (toneOf(color) === 'light' || Math.min(...color) > 140 ? ['slabs', 0xffffff] : ['concrete', 0xb8b4ac])]],
  [/fence-fortified|resource-planks|workbench|campfire-pit/, [wooden(0xc9b8a2)]],
  [/structure-canvas/, [wooden(0xb8a78f)]],
  [/survival\/.*\/tent/, [wooden(0xc0ac90)]],
  [/tractor/, [tractor]],
]

/** How to paint a prop of the kits that have one picture for everything, or null to leave it. */
export function painterFor(url: string): Painter | null {
  const painters = PAINTERS.find(([pattern]) => pattern.test(url))?.[1]
  if (!painters) return null
  let sum = 0
  for (const letter of url.slice(url.lastIndexOf('/') + 1)) sum += letter.charCodeAt(0)
  return painters[sum % painters.length]
}

/** What the props with named colours are made of. */
export const NAMED: Record<string, Paint> = {
  plank: ['wood', 0xffffff],
  plankDark: ['wood', 0xcfc6ba],
  beam: ['wood', 0x9c8a78],
  concrete: ['concrete', 0xffffff],
  concreteDark: ['concrete', 0xd2cec8],
  steel: ['rust', 0x8d918f],
  steelDark: ['rust', 0x6c706e],
  tread: ['rust', 0xb9b9b2],
  warning: ['rust', 0xe0b030],
  wood: ['wood', 0xd2bfa6],
  woodDark: ['wood', 0xa89682],
  woodInner: ['wood', 0xf0d8b0],
  woodBark: ['bark', 0xe0d4c4],
  colorRed: ['sack', 0x8f9468],
  colorRedDark: ['sack', 0x6f7450],
  stone: ['rock', 0xb8b4ae],
  dirt: ['rock', 0xffffff],
  grass: ['grass', 0x9fb070],
}

/** The one-file arenas: by the name of the part and its colour, or by the colour alone. */
const ARENA: [RegExp, Paint][] = [
  // Team deathmatch 1
  [/^BigBox.*:material_9/, ['corrugated', 0xa4472f]],
  [/^BigBox.*:material_6/, ['corrugated', 0xa87a34]],
  [/^Box.*:material_6/, ['wood', 0xd8a870]],
  [/^floors/, ['concrete', 0xc4c0b8]],
  [/:material_9$/, ['brick', 0xffffff]],
  [/:material_6$/, ['plaster', 0xd9c39a]],
  [/:material_3$/, ['rust', 0xb4382a]],
  [/:material_4$/, ['rust', 0xb4b8b8]],
  [/:blue$/, ['rust', 0x2f6590]],
  [/:(material_8|stair|barier)$/, ['concrete', 0xe0ddd6]],
  [/:material_11$/, ['concrete', 0x8e8c88]],
  [/:(material|3\.0|3010|3015|Point)/, ['wood', 0xffffff]],
  // Team deathmatch 2
  [/^(Cube|Pallet|Wood).*:ORANGE$/, ['wood', 0xe0b48a]],
  [/^Concrete_Barrier/, ['concrete', 0xf0ede6]],
  [/^(Cylinder).*:DARK/, ['rubber', 0x333130]],
  [/^(Wall|Room|Cube).*:WHITE-EF$/, ['concrete', 0xe0ddd6]],
  [/^CAR/, ['rust', 0xa8402e]],
  [/:YELLOW$/, ['brick', 0xc8b4a6]],
  [/:WHITE-EF$/, ['rust', 0xd0d0cc]],
  [/:(DARK-2|DARK)$/, ['rust', 0x4c4c4a]],
  [/:BLUE$/, ['rust', 0x2f6590]],
  [/:RED$/, ['rust', 0xb4382a]],
  [/:ORANGE$/, ['rust', 0xb8622a]],
  [/:WOOD$/, ['wood', 0xffffff]],
  [/:D-W-50$/, ['slabs', 0xd8d6d0]],
  [/:(plane|PLANE)$/, ['asphalt', 0xffffff]],
]

export const arenaPaint = (part: string, color: string): Paint =>
  ARENA.find(([pattern]) => pattern.test(`${part}:${color}`))?.[1] ?? ['concrete', 0xffffff]
