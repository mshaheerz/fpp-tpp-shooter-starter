import type { IconName } from './icons'
import type { ButtonSet, Place } from './layout'

export type ButtonId =
  | 'stick' | 'fire' | 'fireLeft' | 'aim' | 'jump' | 'crouch' | 'lie' | 'peekLeft' | 'peekRight' | 'reload' | 'guns' | 'bag' | 'view' | 'pause' | 'torch'
  | 'medkit' | 'use' | 'changeGuns' | 'left' | 'right' | 'gas' | 'brake' | 'handbrake' | 'cannon' | 'machineGun' | 'previous' | 'next' | 'map' | 'kit'

export interface ButtonKind {
  id: ButtonId
  name: string
  icon?: IconName
  /** Its name stands next to the drawing. */
  isWide?: boolean
  /** Diameter, or height for those as wide as their text. */
  size: number
  place: Place
  /** The key it holds down for as long as it is touched. */
  key?: string
  /** Dragging it also turns the view. */
  looks?: boolean
  /** It must stay on the screen, or the player would be stuck. */
  isNeeded?: boolean
}

const left = (x: number, y: number): Place => ({ from: 'left', x, fromY: 'bottom', y })
const middle = (x: number, y: number): Place => ({ from: 'middle', x, fromY: 'bottom', y })
const right = (x: number, y: number): Place => ({ from: 'right', x, fromY: 'bottom', y })
const top = (x: number): Place => ({ from: 'right', x, fromY: 'top', y: 28 })

const PAUSE: ButtonKind = { id: 'pause', name: 'Pause', icon: 'pause', size: 38, place: top(32), isNeeded: true }
const TORCH: ButtonKind = { id: 'torch', name: 'Torch', icon: 'torch', size: 38, place: top(176), key: 'KeyT' }
const CHANGE_GUNS: ButtonKind = { id: 'changeGuns', name: 'Change guns', icon: 'changeGuns', isWide: true, size: 38, place: middle(0, 172), key: 'KeyB' }

const MAP: ButtonKind = { id: 'map', name: 'Map', size: 104, place: { from: 'left', x: 62, fromY: 'top', y: 60 } }

export const BUTTONS: Record<ButtonSet, ButtonKind[]> = {
  foot: [
    { id: 'stick', name: 'Move', size: 112, place: left(110, 100), isNeeded: true },
    { id: 'fireLeft', name: 'Fire, left', icon: 'fire', size: 46, place: left(38, 170), looks: true },
    { id: 'peekLeft', name: 'Peek left', icon: 'peekLeft', size: 42, place: left(204, 150), key: 'KeyQ' },
    { id: 'peekRight', name: 'Peek right', icon: 'peekRight', size: 42, place: left(254, 150), key: 'KeyE' },
    { id: 'medkit', name: 'Med kit', icon: 'medkit', size: 42, place: left(204, 96), key: 'KeyH' },
    { id: 'guns', name: 'Guns', icon: 'guns', isWide: true, size: 40, place: middle(0, 38) },
    { id: 'use', name: 'Pick up, drive', icon: 'pickUp', isWide: true, size: 40, place: middle(96, 126), key: 'KeyF' },
    CHANGE_GUNS,
    { id: 'fire', name: 'Fire', icon: 'fire', size: 76, place: right(106, 114), looks: true, isNeeded: true },
    { id: 'aim', name: 'Aim', icon: 'aim', size: 56, place: right(44, 170), looks: true },
    { id: 'jump', name: 'Jump, climb', icon: 'jump', size: 52, place: right(38, 100), key: 'Space' },
    { id: 'crouch', name: 'Crouch, slide', icon: 'crouch', size: 50, place: right(44, 36) },
    { id: 'lie', name: 'Lie down', icon: 'lie', size: 46, place: right(104, 34) },
    { id: 'reload', name: 'Reload', icon: 'reload', size: 46, place: right(170, 64), key: 'KeyR' },
    { id: 'kit', name: 'Grenades, knife', icon: 'grenade', size: 46, place: right(116, 180), looks: true },
    MAP,
    PAUSE,
    { id: 'view', name: 'First or third person', icon: 'view', size: 38, place: top(80), key: 'KeyV' },
    { id: 'bag', name: 'Bag', icon: 'bag', size: 38, place: top(128), key: 'KeyB' },
    TORCH,
  ],
  car: [
    { id: 'left', name: 'Left', icon: 'left', size: 72, place: left(62, 76), key: 'KeyA', isNeeded: true },
    { id: 'right', name: 'Right', icon: 'right', size: 72, place: left(152, 76), key: 'KeyD', isNeeded: true },
    { id: 'gas', name: 'Gas', icon: 'gas', size: 76, place: right(54, 90), key: 'KeyW', isNeeded: true },
    { id: 'brake', name: 'Brake, backwards', icon: 'brake', size: 62, place: right(138, 46), key: 'KeyS', isNeeded: true },
    { id: 'handbrake', name: 'Handbrake', icon: 'handbrake', size: 48, place: right(142, 112), key: 'Space' },
    { id: 'cannon', name: 'Cannon', icon: 'cannon', size: 66, place: right(50, 178), looks: true },
    { id: 'machineGun', name: 'Machine gun', icon: 'machineGun', size: 54, place: right(126, 178), looks: true },
    { id: 'use', name: 'Get out', icon: 'getOut', isWide: true, size: 38, place: top(104), key: 'KeyF', isNeeded: true },
    CHANGE_GUNS,
    MAP,
    PAUSE,
    TORCH,
  ],
  dead: [
    MAP,
    { id: 'previous', name: 'Previous', icon: 'left', size: 56, place: left(60, 60), key: 'ArrowLeft' },
    { id: 'next', name: 'Next', icon: 'right', size: 56, place: right(60, 60), key: 'ArrowRight' },
    { ...CHANGE_GUNS, place: right(110, 130) },
    PAUSE,
  ],
}
