import { BLAST_DAMAGE } from '../setup/explosions'
import { MAIN_GUNS, pickGun, watchPickedGuns, type MainGun } from '../weapon/loadout'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'
import { el } from './dom'

const SUMMARIES: Record<MainGun, string> = {
  ak47: 'Hits hard, but kicks',
  vx9: 'Fast and steady',
  sniper: 'For far away, with an 8x scope',
  launcher: 'Blows things up. Two rockets',
}

/** Bars are full at this much damage, and at this many rounds per minute. */
const MOST_POWER = 100
const MOST_ROUNDS = 800

/** How hard a gun hits and how fast it fires. */
function createStats(id: WeaponId): HTMLElement {
  const { damage, rpm, isLauncher } = WEAPONS[id]
  const power = isLauncher ? BLAST_DAMAGE : damage
  const row = (name: string, value: number, most: number, unit: string) => {
    const bar = el('i')
    bar.style.setProperty('--share', `${Math.min(100, (value / most) * 100)}%`)
    const number = el('b', '', String(value))
    number.title = unit
    return el('div', 'gun-stat', el('em', '', name), bar, number)
  }
  return el('div', 'gun-stats', row('Power', power, MOST_POWER, 'Damage to the body with one shot'), row('Speed', rpm, MOST_ROUNDS, 'Shots per minute'))
}

function createPicture(id: WeaponId): HTMLImageElement {
  const picture = el('img')
  picture.src = `./assets/weapons/pictures/${id}.webp`
  picture.alt = ''
  picture.draggable = false
  return picture
}

/** The two main guns to play with. Every picker shows the same choice. */
export function createGunPicker(onPick?: () => void): HTMLElement {
  const place = (index: 0 | 1) => {
    const tiles = MAIN_GUNS.map((id) => {
      const tile = el('button', 'gun-tile', createPicture(id), el('strong', '', WEAPONS[id].name), el('span', '', SUMMARIES[id]), createStats(id))
      tile.type = 'button'
      tile.dataset.nav = ''
      tile.dataset.gun = id
      tile.addEventListener('click', () => {
        pickGun(index, id)
        onPick?.()
      })
      return { id, tile }
    })
    watchPickedGuns((guns) => { for (const { id, tile } of tiles) tile.setAttribute('aria-pressed', String(guns[index] === id)) })
    return el('section', '', el('h3', 'step-title', index === 0 ? 'First gun ' : 'Second gun ', el('kbd', '', String(index + 1))),
      el('div', 'gun-tiles', ...tiles.map(({ tile }) => tile)))
  }
  return el('div', 'gun-picker', place(0), place(1),
    el('section', 'gun-extra', createPicture('pistol'), el('strong', '', WEAPONS.pistol.name, ' ', el('kbd', '', '3')), createStats('pistol'),
      el('p', '', 'You always have the pistol, and the knife ', el('kbd', '', '4'), '.')))
}

/** An entry among a match's options that shows the picked guns and opens the page to change them. */
export function createGunsRow(onOpen: () => void): HTMLElement {
  const names = el('span', 'guns-value')
  const row = el('button', 'option-row guns-row', el('span', 'option-label', 'Your guns'), names)
  row.type = 'button'
  row.dataset.nav = ''
  row.dataset.opens = 'guns'
  row.addEventListener('click', onOpen)
  watchPickedGuns((guns) => { names.textContent = guns.map((id) => WEAPONS[id].name).join(', ') })
  return row
}
