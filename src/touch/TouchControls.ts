import { el } from '../menu/dom'
import type { HUDFrame } from '../HUD'
import type { InputManager } from '../InputManager'
import { BUTTONS, type ButtonId, type ButtonKind } from './buttons'
import { icon, type IconName } from './icons'
import type { PictureId } from '../setup/itemPictures'
import { arranged, unit, type Arranged, type ButtonSet } from './layout'

/** How much further a finger turns the view than a mouse that moves as many pixels. */
const LOOK_SPEED = 3
/** Share of the stick's radius in which nothing happens. */
const DEAD_ZONE = 0.18
/** Pushed this many radii, in any direction, the player sprints. */
const SPRINT_FROM = 1.2
/** Closer to the edge of the screen (px), a finger can hardly get. */
const EDGE = 14
/** A touch of the aim button shorter than this (ms) keeps aiming until the next one. */
const TAP = 250
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft']

type Finger = { button: ButtonKind | null; x: number; y: number; since: number; isStick: boolean }

/** What the buttons show depends on this, along with what the overlay shows. */
export interface TouchState extends HUDFrame {
  isDark: boolean
  isProne: boolean
}

/**
 * Sticks and buttons for playing on a phone. They press the same keys as a keyboard would, so the
 * rest of the game doesn't know the difference.
 */
export class TouchControls {
  readonly root = el('div', 'touch-controls hidden')
  private readonly map = el('button', 'touch-map')
  private readonly buttons = new Map<ButtonId, { kind: ButtonKind; element: HTMLElement }>()
  private knob = el('i')
  private readonly fingers = new Map<number, Finger>()
  private set: ButtonSet | null = null
  private stickAt = { x: 0, y: 0 }
  private isCrouching = false
  /** Aiming goes on without a finger. */
  private isAimHeld = false
  private isMapOpen = false
  private state: TouchState | null = null
  private shownGuns = ''
  /** The player asked for the pause menu. */
  onPause?: () => void

  constructor(private input: InputManager, private pictures: Map<PictureId, string>) {
    this.map.type = 'button'
    this.map.setAttribute('aria-label', 'Whole map')
    document.body.append(this.root)
    const listen = (type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', act: (event: PointerEvent) => void) =>
      this.root.addEventListener(type, (event) => { event.preventDefault(); act(event) })
    listen('pointerdown', (event) => this.touch(event))
    listen('pointermove', (event) => this.drag(event))
    listen('pointerup', (event) => this.lift(event.pointerId))
    listen('pointercancel', (event) => this.lift(event.pointerId, true))
    // Otherwise the browser makes mouse clicks and a menu of it.
    for (const type of ['touchstart', 'contextmenu']) this.root.addEventListener(type, (event) => event.preventDefault(), { passive: false })
    window.addEventListener('resize', () => this.placeAll())
    window.addEventListener('blur', () => this.letGo())
  }

  /** Show the buttons that fit what the player is doing; null hides them all. Call every frame. */
  update(state: TouchState | null) {
    this.state = state
    this.root.classList.toggle('hidden', state === null)
    if (!state) {
      if (this.set !== null) this.letGo()
      this.set = null
      return
    }
    const set = state.death || state.watching ? 'dead' : state.driving ? 'car' : 'foot'
    if (set !== this.set) this.build(set)
    this.showWhatFits(state)
  }

  /** The layout was changed. */
  rebuild() {
    this.set = null
  }

  /** Let go of everything, such as when a menu opens. */
  letGo() {
    for (const id of [...this.fingers.keys()]) this.lift(id, true)
    this.isCrouching = this.isAimHeld = this.isMapOpen = false
    for (const key of ['KeyC', 'Tab']) this.input.release(key)
    this.input.lmb = this.input.rmb = false
  }

  // ── Buttons ───────────────────────────────────────────────────────────────

  private build(set: ButtonSet) {
    this.letGo()
    this.set = set
    this.shownGuns = ''
    this.buttons.clear()
    this.root.replaceChildren(this.map)
    for (const kind of BUTTONS[set]) {
      if (arranged(set, kind.id, kind.place).hidden) continue
      const element = createButton(kind)
      if (kind.id === 'stick') this.knob = element.querySelector('i')!
      this.buttons.set(kind.id, { kind, element })
      this.root.append(element)
    }
    this.placeAll()
  }

  private placeAll() {
    const { set } = this
    if (!set) return
    this.root.style.setProperty('--unit', `${unit()}px`)
    for (const { kind, element } of this.buttons.values()) placeButton(element, kind, arranged(set, kind.id, kind.place))
  }

  private showWhatFits(state: TouchState) {
    const show = (id: ButtonId, isShown: boolean) => this.buttons.get(id)?.element.classList.toggle('hidden', !isShown)
    const light = (id: ButtonId, isOn: boolean) => this.buttons.get(id)?.element.classList.toggle('is-on', isOn)
    // `promptKey` is set for a message rather than something to do.
    const canUse = state.driving !== undefined || (state.prompt !== undefined && !state.promptKey && !state.isBagFull)
    show('use', canUse)
    if (!state.driving) this.describeUse(state.prompt ?? '')
    show('changeGuns', state.canPickGuns === true)
    show('torch', state.isDark)
    show('medkit', (state.medkits ?? 0) > 0)
    this.buttons.get('medkit')?.element.setAttribute('data-count', String(state.medkits ?? 0))
    show('cannon', state.driving?.cannon !== undefined)
    show('machineGun', state.driving?.cannon !== undefined)
    show('reload', state.magSize > 0)
    const canSwitch = state.watching?.canSwitch ?? state.death?.canWatch ?? false
    show('previous', canSwitch)
    show('next', canSwitch)
    if (state.isProne) this.stand()
    light('crouch', this.isCrouching)
    light('lie', state.isProne)
    light('aim', state.ads > 0.5)
    this.root.classList.toggle('has-map', this.isMapOpen)
    if (this.buttons.has('guns')) this.showGuns(state)
  }

  private describeUse(prompt: string) {
    const element = this.buttons.get('use')?.element
    if (element && element.textContent !== prompt) label(element, prompt.startsWith('Drive') ? 'car' : 'pickUp', prompt)
  }

  /** The player's health, and the guns to switch between. */
  private showGuns(state: TouchState) {
    const { weapons, current, ammoMag, ammoReserve, magSize, reload, health, maxHealth, armor } = state
    const now = JSON.stringify([weapons, current, ammoMag, ammoReserve, reload !== null, Math.ceil(health), Math.round(armor * 50)])
    if (now === this.shownGuns) return
    this.shownGuns = now
    const share = Math.max(0, Math.min(1, health / maxHealth))
    const bar = el('div', `touch-health${share <= 0.25 ? ' is-low' : ''}`, el('strong', '', String(Math.ceil(health))), el('i'))
    bar.style.setProperty('--health', `${share * 100}%`)
    bar.style.setProperty('--armor', `${armor * 100}%`)
    const rounds = magSize === 0 ? '' : reload !== null ? 'Reloading' : `${ammoMag} / ${ammoReserve}`
    this.buttons.get('guns')!.element.replaceChildren(bar, el('div', 'touch-gun-list', ...weapons.map(({ id, key, name, scope }) => {
      const gun = el('span', `touch-gun${id === current ? ' is-on' : ''}`, this.picture(id, name), el('small', '', id === current && rounds ? rounds : scope ?? ''))
      gun.dataset.key = `Digit${key}`
      return gun
    })))
  }

  private picture(id: PictureId, name: string) {
    const image = el('img')
    image.src = this.pictures.get(id) ?? ''
    image.alt = name
    image.draggable = false
    return image
  }

  // ── Fingers ───────────────────────────────────────────────────────────────

  private touch(event: PointerEvent) {
    const target = event.target as Element
    this.root.setPointerCapture(event.pointerId)
    if (target === this.map || this.isMapOpen) {
      this.isMapOpen = !this.isMapOpen
      if (this.isMapOpen) this.input.press('Tab')
      else this.input.release('Tab')
      return
    }
    const element = target.closest<HTMLElement>('[data-button]')
    const button = this.buttons.get(element?.dataset.button as ButtonId)?.kind ?? null
    const { clientX: x, clientY: y } = event
    // Anywhere low on the left will do for the stick, which then goes to the finger.
    const isStick = button?.id === 'stick'
      || (!button && this.set === 'foot' && this.buttons.has('stick') && x < innerWidth * 0.36 && y > innerHeight * 0.4)
    if (isStick && [...this.fingers.values()].some((finger) => finger.isStick)) return
    this.fingers.set(event.pointerId, { button, x, y, since: event.timeStamp, isStick })
    if (isStick) {
      this.stickAt = { x, y }
      const stick = this.buttons.get('stick')!.element
      stick.style.left = `${x}px`
      stick.style.top = `${y}px`
      stick.classList.add('is-held')
      return
    }
    if (!button) return
    element!.classList.add('is-held')
    this.press(button, target)
  }

  private drag({ pointerId, clientX: x, clientY: y }: PointerEvent) {
    const finger = this.fingers.get(pointerId)
    if (!finger) return
    if (finger.isStick) this.steer(x, y)
    else if (!finger.button || finger.button.looks) this.input.look((x - finger.x) * LOOK_SPEED, (y - finger.y) * LOOK_SPEED)
    finger.x = x
    finger.y = y
  }

  private lift(pointerId: number, wasTaken = false) {
    const finger = this.fingers.get(pointerId)
    if (!finger) return
    this.fingers.delete(pointerId)
    if (finger.isStick) {
      this.input.stick = null
      for (const key of MOVE_KEYS) this.input.release(key)
      this.knob.style.transform = ''
      const stick = this.buttons.get('stick')
      stick?.element.classList.remove('is-held', 'is-sprinting')
      if (stick && this.set) placeButton(stick.element, stick.kind, arranged(this.set, 'stick', stick.kind.place))
      return
    }
    const { button } = finger
    if (!button) return
    this.buttons.get(button.id)?.element.classList.remove('is-held')
    if (button.key) this.input.release(button.key)
    if (button.id === 'fire' || button.id === 'fireLeft' || button.id === 'cannon') {
      const isStillHeld = [...this.fingers.values()].some((other) => other.button?.id === 'fire' || other.button?.id === 'fireLeft' || other.button?.id === 'cannon')
      this.input.lmb = isStillHeld
    }
    if (button.id === 'machineGun') this.input.rmb = false
    if (button.id === 'aim') this.stopAiming(!wasTaken && performance.now() - finger.since < TAP)
  }

  private press({ id, key }: ButtonKind, target: Element) {
    const { input } = this
    if (id === 'jump') this.stand()
    if (key) input.press(key)
    switch (id) {
      case 'fire':
      case 'fireLeft':
      case 'cannon':
        input.lmb = true
        break
      case 'machineGun':
        input.rmb = true
        break
      case 'aim':
        // The second touch ends it, when the finger is lifted.
        input.rmb = !this.isAimHeld
        break
      case 'crouch':
        this.crouch()
        break
      case 'lie':
        this.stand()
        input.press('KeyZ')
        input.release('KeyZ')
        break
      case 'pause':
        this.onPause?.()
        break
      case 'guns': {
        const gun = target.closest<HTMLElement>('[data-key]')?.dataset.key
        if (!gun) break
        this.isAimHeld = input.rmb = false
        input.press(gun)
        input.release(gun)
        break
      }
      case 'view':
        this.isAimHeld = input.rmb = false
        break
    }
  }

  /** In third person the game itself keeps a scope open after a tap. */
  private stopAiming(wasTap: boolean) {
    const staysByItself = this.state?.mode === 'TPP' && this.state.hasSight
    this.isAimHeld = wasTap && !this.isAimHeld && !staysByItself
    this.input.rmb = this.isAimHeld
  }

  /** A tap crouches until the next one, and slides while sprinting. */
  private crouch() {
    const { input } = this
    // Only forward: a slide goes nowhere else.
    const canSlide = input.isDown('ShiftLeft') && input.isDown('KeyW')
    if (this.isCrouching) {
      this.stand()
      return
    }
    input.press('KeyC')
    // Getting up from the ground is a press as well, and ends crouched.
    if (canSlide) input.release('KeyC')
    else this.isCrouching = true
  }

  private stand() {
    if (!this.isCrouching) return
    this.isCrouching = false
    this.input.release('KeyC')
  }

  private steer(x: number, y: number) {
    const { input } = this
    const stick = this.buttons.get('stick')
    if (!stick) return
    const radius = stick.element.offsetWidth / 2
    const dx = (x - this.stickAt.x) / radius
    const dy = (y - this.stickAt.y) / radius
    const length = Math.hypot(dx, dy)
    const shown = Math.min(1, length) * radius / Math.max(length, 1e-3)
    this.knob.style.transform = `translate(${dx * shown}px, ${dy * shown}px)`
    const isMoving = length > DEAD_ZONE
    input.stick = isMoving ? { x: dx / length, y: -dy / length } : null
    const hold = (key: string, isHeld: boolean) => (isHeld ? input.press(key) : input.release(key))
    // The keys as well, for all that asks for a direction, such as climbing.
    hold('KeyW', isMoving && -dy / length > 0.38)
    hold('KeyS', isMoving && dy / length > 0.38)
    hold('KeyA', isMoving && -dx / length > 0.38)
    hold('KeyD', isMoving && dx / length > 0.38)
    // With less room than that up to the edge of the screen, the edge will do.
    const roomX = (dx < 0 ? this.stickAt.x : innerWidth - this.stickAt.x) - EDGE
    const roomY = (dy < 0 ? this.stickAt.y : innerHeight - this.stickAt.y) - EDGE
    const room = Math.min(roomX * length / Math.max(Math.abs(dx), 1e-3), roomY * length / Math.max(Math.abs(dy), 1e-3)) / radius
    const sprints = length > Math.max(0.7, Math.min(SPRINT_FROM, room))
    if (sprints && !input.isDown('ShiftLeft')) this.stand()
    hold('ShiftLeft', sprints)
    stick.element.classList.toggle('is-sprinting', sprints)
  }
}

/** A button as it looks in the game and in the layout editor. */
export function createButton(kind: ButtonKind): HTMLElement {
  const element = el('div', `touch-button is-${kind.id}`)
  element.dataset.button = kind.id
  element.setAttribute('role', 'button')
  element.setAttribute('aria-label', kind.name)
  if (kind.icon && !kind.isWide) element.innerHTML = icon(kind.icon)
  else if (kind.id === 'stick') element.append(el('i'))
  else {
    element.classList.add('is-wide')
    if (kind.icon) label(element, kind.icon, kind.name)
    else element.textContent = kind.name
  }
  return element
}

/** A drawing with a few words next to it. */
function label(element: HTMLElement, drawing: IconName, text: string) {
  element.innerHTML = icon(drawing)
  element.append(el('span', '', text))
}

/** Put a button where it belongs, all of it on the screen. */
export function placeButton(element: HTMLElement, { size }: ButtonKind, { from, x, fromY, y, scale, opacity }: Arranged) {
  const pixels = unit()
  const height = size * scale * pixels
  element.style.setProperty('--size', `${height}px`)
  element.style.opacity = String(opacity)
  const reach = height / 2 + 2
  const across = from === 'left' ? x * pixels : from === 'right' ? innerWidth - x * pixels : innerWidth / 2 + x * pixels
  const down = fromY === 'top' ? y * pixels : innerHeight - y * pixels
  // CSS knows where the phone's camera is.
  element.style.left = `clamp(calc(${reach}px + env(safe-area-inset-left)), ${across}px, calc(100% - ${reach}px - env(safe-area-inset-right)))`
  element.style.top = `clamp(${reach}px, ${down}px, calc(100% - ${reach}px))`
}
