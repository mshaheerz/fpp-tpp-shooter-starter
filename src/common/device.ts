/** Whether the player's main way to point is a finger, as on a phone. A laptop with a touch screen doesn't count. */
export const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches
