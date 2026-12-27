/** How a button is used: only for as long as it is held, or once to start and once more to stop. Mixed can do both. */
export const PRESS_MODES = ['hold', 'tap', 'mixed'] as const
export type PressMode = (typeof PRESS_MODES)[number]

/** Shorter presses than this (s) are taps. */
export const TAP_TIME = 0.25

/** Something that goes on while a button is held, or from one tap to the next. */
export class HeldButton {
  private isKept = false
  /** This press ended what a tap began. */
  private isClosing = false
  private wasDown = false
  private time = 0

  read(isDown: boolean, mode: PressMode, dt: number): boolean {
    const isPress = isDown && !this.wasDown
    const isRelease = !isDown && this.wasDown
    this.wasDown = isDown
    if (mode === 'hold') {
      this.isKept = this.isClosing = false
      return isDown
    }
    if (isPress) {
      this.isClosing = this.isKept
      this.isKept = mode === 'tap' && !this.isClosing
      this.time = 0
    } else if (isRelease) {
      if (mode === 'mixed' && !this.isClosing && this.time < TAP_TIME) this.isKept = true
    } else {
      this.time += dt
    }
    return this.isKept || (isDown && !this.isClosing)
  }

  /** Stop what a tap began. */
  drop() {
    this.isKept = false
  }
}
