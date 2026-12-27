import type AudioManager from '../audio/AudioManager'
import { listBag } from '../modes/Backpack'
import { describeItem, GUN_KINDS, isScope, ITEM_NAMES, type Item, type ItemKind } from '../modes/Loot'
import type { BagAccess } from '../modes/session'
import type { PictureId } from '../setup/itemPictures'
import { ALL_SCOPES, SCOPES, scopeFits, takesScopes, type ScopeId } from '../weapon/scopes'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import { isTouch } from '../common/device'
import { closeButton, el, enableMenuKeys } from './dom'

export interface BagScreenDeps {
  audio: AudioManager
  logic: WeaponLogicSystem
  pictures: Map<PictureId, string>
  /** What can be found and dropped here; undefined where the player has everything. */
  getAccess: () => BagAccess | undefined
  useMedkit: () => void
  /** The player picked the guns, and can pick others later. */
  hasPickedGuns: () => boolean
  /** Close it and go on playing. */
  onClose: () => void
}

/** What is being dragged. */
type Load = { from: 'ground'; item: Item } | { from: 'bag'; kind: ItemKind } | { from: 'gun'; weapon: WeaponId } | { from: 'mount'; weapon: WeaponId; scope: ScopeId }

const kindOfGun = (weapon: WeaponId) => (Object.keys(GUN_KINDS) as ItemKind[]).find((kind) => GUN_KINDS[kind] === weapon)

const capital = (text: string) => text[0].toUpperCase() + text.slice(1)

/** The player's bag, over the game, which goes on behind it. */
export class BagScreen {
  private readonly root = document.getElementById('bag-screen')!
  private readonly ground = el('div', 'bag-list')
  private readonly bag = el('div', 'bag-list')
  private readonly guns = el('div', 'bag-guns')
  private readonly space = el('span', 'bag-space')
  private readonly bar = el('div', 'bag-bar', el('i'))
  private readonly groundColumn = el('section', 'bag-column is-ground', el('h3', '', 'On the ground'), this.ground)
  private readonly bagColumn = el('section', 'bag-column', el('h3', '', 'In the bag', this.space), this.bar, this.bag)
  private readonly gunsHint = el('span', '', ' To pick other guns, press it after dying or between rounds.')
  /** What the screen shows, to draw it again only when that changes. */
  private shown = ''
  private load: Load | null = null

  constructor(private deps: BagScreenDeps) {
    this.root.append(
      el('h2', 'screen-title', 'Bag'),
      el('div', 'bag-columns', this.groundColumn, this.bagColumn, el('section', 'bag-column is-guns', el('h3', '', 'Guns'), this.guns)),
      el('p', 'bag-hint', el('kbd', '', 'B'), ' closes the bag. The game goes on meanwhile.', this.gunsHint),
    )
    if (isTouch) this.root.append(closeButton(() => deps.onClose()))
    enableMenuKeys(this.root, deps.audio, () => deps.onClose())
    // Space jumps; it must not press the button that was used last as well.
    for (const type of ['keydown', 'keyup'] as const) {
      this.root.addEventListener(type, (event) => { if (event.code === 'Space') event.preventDefault() })
    }
    this.root.addEventListener('contextmenu', (event) => event.preventDefault())
    this.root.addEventListener('dragend', () => { this.load = null; this.root.classList.remove('is-dragging') })
    this.acceptDrops(this.groundColumn, (load) => load.from !== 'ground', (load) => this.toGround(load))
    this.acceptDrops(this.bagColumn, (load) => load.from === 'ground' || load.from === 'mount', (load) => {
      if (load.from === 'ground') this.take(load.item.id)
      else if (load.from === 'mount') this.unfit(load.weapon)
    })
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  open() {
    this.shown = ''
    this.gunsHint.classList.toggle('hidden', !this.deps.hasPickedGuns())
    this.root.classList.remove('hidden')
    this.update()
  }

  close() {
    this.load = null
    this.root.classList.remove('is-dragging')
    this.root.classList.add('hidden')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  /** Show what has changed; call every frame. */
  update() {
    // Drawing it again would take away what the mouse holds.
    if (!this.isOpen() || this.load) return
    const { logic, getAccess } = this.deps
    const access = getAccess()
    const items = listBag(logic, access?.medkits ?? 0)
    const nearby = access?.nearby ?? []
    const guns = logic.carried
    const now = JSON.stringify([
      access !== undefined, items, nearby.map(({ id }) => id), logic.current,
      guns.map(({ id, key }) => [id, key, logic.loaded[id], logic.scopes.on(id)]), logic.reserve,
    ])
    if (now === this.shown) return
    this.shown = now
    const focused = (document.activeElement as HTMLElement | null)?.dataset.id

    this.groundColumn.classList.toggle('hidden', !access)
    this.ground.replaceChildren(...nearby.map((item) => this.groundRow(item, access!)))
    if (nearby.length === 0) this.ground.append(el('p', 'bag-empty', 'Nothing within reach.'))
    this.bag.replaceChildren(...items.map(({ kind, count }) => this.bagRow(kind, count, access)))
    if (items.length === 0) this.bag.append(el('p', 'bag-empty', 'Empty.'))
    this.guns.replaceChildren(...guns.map(({ id, key }) => this.gunCard(id, key, access)))
    this.showSpace(access)
    if (focused) this.root.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus({ preventScroll: true })
  }

  private showSpace(access: BagAccess | undefined) {
    this.space.textContent = access ? `${Math.round(access.space.used)} of ${access.space.total}` : ''
    this.bar.classList.toggle('hidden', !access)
    if (!access) return
    const filled = Math.min(1, access.space.used / access.space.total)
    this.bar.style.setProperty('--filled', `${filled * 100}%`)
    this.bar.classList.toggle('is-full', filled > 0.9)
  }

  // ── Parts ─────────────────────────────────────────────────────────────────

  private groundRow(item: Item, access: BagAccess): HTMLElement {
    const fits = access.hasRoom(item)
    const row = this.row(GUN_KINDS[item.kind] ?? item.kind, capital(describeItem(item)), '',
      this.button(fits ? 'Take' : 'No room', `take-${item.id}`, () => this.take(item.id), !fits))
    this.makeDraggable(row, { from: 'ground', item })
    return row
  }

  private bagRow(kind: ItemKind, count: number, access: BagAccess | undefined): HTMLElement {
    const actions: HTMLElement[] = []
    if (kind === 'medkit') actions.push(this.button('Use', 'use-medkit', this.deps.useMedkit))
    if (access) actions.push(this.button('Drop', `drop-${kind}`, () => this.toGround({ from: 'bag', kind })))
    const row = this.row(kind, capital(ITEM_NAMES[kind]), String(count), ...actions)
    if (access || isScope(kind)) this.makeDraggable(row, { from: 'bag', kind })
    return row
  }

  private row(picture: PictureId, name: string, count: string, ...actions: HTMLElement[]): HTMLElement {
    return el('div', 'bag-row', this.picture(picture), el('span', 'bag-name', name), el('strong', '', count), ...actions)
  }

  private gunCard(id: WeaponId, key: string, access: BagAccess | undefined): HTMLElement {
    const { logic } = this.deps
    const { name, ammo } = WEAPONS[id]
    const isHeld = logic.current === id
    const scope = logic.scopes.on(id)
    const hold = el('button', 'gun-hold', this.picture(id), el('span', 'gun-name', el('kbd', '', key), name),
      el('span', 'gun-rounds', ammo ? `${logic.loaded[id]} / ${logic.reserve[ammo]}` : ''))
    hold.type = 'button'
    hold.setAttribute('aria-pressed', String(isHeld))
    hold.setAttribute('aria-label', `Hold ${name}`)
    this.navigable(hold, `hold-${id}`, () => logic.requestSwitch(id))
    const card = el('div', `gun-card${isHeld ? ' is-held' : ''}`, hold)

    const extras = el('div', 'gun-extras')
    if (takesScopes(id)) {
      extras.append(this.scopeButton(id, null, scope === null, true))
      for (const other of ALL_SCOPES) {
        if (scopeFits(other, id)) extras.append(this.scopeButton(id, other, scope === other, logic.scopes.count(other) > 0))
      }
    }
    if (access && kindOfGun(id)) extras.append(this.button('Drop', `drop-gun-${id}`, () => this.toGround({ from: 'gun', weapon: id })))
    if (extras.childElementCount > 0) card.append(extras)

    if (access && kindOfGun(id)) this.makeDraggable(hold, { from: 'gun', weapon: id })
    this.acceptDrops(card, (load) => load.from === 'bag' && isScope(load.kind) && scopeFits(load.kind, id) || load.from === 'mount' && load.weapon !== id && scopeFits(load.scope, id), (load) => {
      if (load.from === 'bag' && isScope(load.kind)) this.fit(load.kind, id)
      if (load.from !== 'mount') return
      logic.scopes.unfit(load.weapon)
      this.fit(load.scope, id)
    })
    return card
  }

  /** One of the scopes a gun can have, or none. */
  private scopeButton(weapon: WeaponId, scope: ScopeId | null, isOn: boolean, isThere: boolean): HTMLElement {
    const button = this.button(scope ? SCOPES[scope].label : 'No scope', `scope-${weapon}-${scope ?? 'none'}`, () => {
      if (isOn) return
      if (scope) this.fit(scope, weapon)
      else this.unfit(weapon)
    }, !isOn && !isThere)
    button.classList.add('is-choice')
    button.setAttribute('aria-pressed', String(isOn))
    button.setAttribute('aria-label', `${WEAPONS[weapon].name}: ${scope ? SCOPES[scope].name : 'no scope'}`)
    if (isOn && scope) this.makeDraggable(button, { from: 'mount', weapon, scope })
    return button
  }

  private picture(id: PictureId): HTMLElement {
    const image = el('img', 'bag-picture')
    image.src = this.deps.pictures.get(id) ?? ''
    image.alt = ''
    image.draggable = false
    return image
  }

  private button(label: string, id: string, onClick: () => void, disabled = false): HTMLButtonElement {
    const button = el('button', 'bag-button', label)
    button.type = 'button'
    button.disabled = disabled
    this.navigable(button, id, onClick)
    return button
  }

  private navigable(button: HTMLButtonElement, id: string, onClick: () => void) {
    if (!button.disabled) button.dataset.nav = ''
    button.dataset.id = id
    button.addEventListener('click', onClick)
  }

  // ── Dragging ──────────────────────────────────────────────────────────────

  private makeDraggable(element: HTMLElement, load: Load) {
    // A long press would start it on a phone, where everything has a button.
    if (isTouch) return
    element.draggable = true
    element.addEventListener('dragstart', (event) => {
      event.stopPropagation()
      this.load = load
      this.root.classList.add('is-dragging')
      event.dataTransfer!.effectAllowed = 'move'
      // Firefox doesn't drag without data.
      event.dataTransfer!.setData('text/plain', '')
    })
  }

  private acceptDrops(place: HTMLElement, accepts: (load: Load) => boolean, onDrop: (load: Load) => void) {
    const isWelcome = () => this.load !== null && accepts(this.load)
    // Browsers ask with both whether something can be let go here.
    for (const type of ['dragenter', 'dragover'] as const) {
      place.addEventListener(type, (event) => {
        if (!isWelcome()) return
        event.preventDefault()
        place.classList.add('is-target')
      })
    }
    place.addEventListener('dragleave', () => place.classList.remove('is-target'))
    place.addEventListener('drop', (event) => {
      place.classList.remove('is-target')
      if (!isWelcome()) return
      event.preventDefault()
      const load = this.load!
      this.load = null
      this.root.classList.remove('is-dragging')
      onDrop(load)
    })
  }

  // ── What happens ──────────────────────────────────────────────────────────

  private take(id: number) {
    this.deps.getAccess()?.take(id)
  }

  private toGround(load: Load) {
    const access = this.deps.getAccess()
    if (!access) return
    if (load.from === 'bag') access.drop(load.kind)
    if (load.from === 'gun') access.drop(kindOfGun(load.weapon)!)
    if (load.from === 'mount') {
      this.deps.logic.scopes.unfit(load.weapon)
      access.drop(load.scope)
    }
    this.deps.audio.play('rustle', { volume: 1.6 })
  }

  private fit(scope: ScopeId, weapon: WeaponId) {
    if (this.deps.logic.scopes.fit(scope, weapon)) this.deps.audio.play('pistolMagIn')
  }

  private unfit(weapon: WeaponId) {
    this.deps.logic.scopes.unfit(weapon)
    this.deps.audio.play('pistolMagOut')
  }
}
