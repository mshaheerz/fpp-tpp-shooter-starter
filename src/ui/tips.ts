import { isTouch } from '../common/device'

const ALL_TIPS = [
  'Press [C] while sprinting to slide into cover.',
  'Hold [Q] or [E] to lean around a corner without showing much of yourself.',
  'Press [Z] to lie down. Crawling makes you a small target.',
  'A quick right click looks through the scope in third person.',
  'Press [B] to open your bag and put another scope on your gun.',
  'Press [V] to change between first and third person.',
  'Hold [Tab] to see the whole map.',
  'Red drums explode. Shoot one when somebody hides behind it.',
  'Press [F] next to a car to drive it, and again to get out.',
  'A hit to the head does the most damage.',
  'Press [T] for a torch when you play at night.',
]

/** Shown while loading. Keys are in square brackets; on a phone, tips about keys and the mouse are left out. */
export const TIPS = isTouch ? ALL_TIPS.filter((tip) => !/\[|click/.test(tip)) : ALL_TIPS
