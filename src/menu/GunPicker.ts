import { MAIN_GUNS, pickGun, watchPickedGuns, type MainGun } from '../weapon/loadout'
import { WEAPONS } from '../weapon/WeaponData'
import { el } from './dom'

const SUMMARIES: Record<MainGun, string> = {
  ak47: 'Hits hard, but kicks',
  vx9: 'Fast and steady',
  sniper: 'For far away, with an 8x scope',
  launcher: 'Blows things up. Two rockets',
}

/** The two main guns to play with. Every picker shows the same choice. */
export function createGunPicker(onPick?: () => void): HTMLElement {
  const place = (index: 0 | 1) => {
    const tiles = MAIN_GUNS.map((id) => {
      const picture = el('img')
      picture.src = `./assets/weapons/pictures/${id}.webp`
      picture.alt = ''
      picture.draggable = false
      const tile = el('button', 'gun-tile', picture, el('strong', '', WEAPONS[id].name), el('span', '', SUMMARIES[id]))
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
    el('p', '', 'You always have the pistol ', el('kbd', '', '3'), ' and the knife ', el('kbd', '', '4'), ' too.'))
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
