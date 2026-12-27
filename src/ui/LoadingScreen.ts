import { TIPS } from './tips'

/** What happens while loading: what the player reads, and roughly how long it takes compared to the others. */
const STEPS = {
  engine: { label: 'Starting up', share: 3 },
  menu: { label: 'Opening the menu', share: 1 },
  map: { label: 'Building the map', share: 3 },
  soldiers: { label: 'Getting the soldiers', share: 1.5 },
  weapons: { label: 'Getting the weapons', share: 1 },
  overview: { label: 'Drawing the map', share: 5 },
  gear: { label: 'Packing the gear', share: 2 },
  host: { label: 'Waiting for the host', share: 1 },
  light: { label: 'Preparing light and shadows', share: 3 },
  textures: { label: 'Preparing surfaces', share: 0.5 },
  picture: { label: 'Almost ready', share: 2 },
} as const
export type LoadingStep = keyof typeof STEPS

/** The steps of each kind of loading, in order. */
export const LOADING_PLANS = {
  page: ['engine', 'menu'],
  firstMatch: ['map', 'soldiers', 'weapons', 'overview', 'gear', 'host', 'light', 'textures', 'picture'],
  nextMatch: ['soldiers', 'map', 'overview', 'host', 'light', 'textures', 'picture'],
  restart: ['light', 'textures', 'picture'],
} as const satisfies Record<string, readonly LoadingStep[]>

export interface LoadingSubject {
  title: string
  detail: string
  /** Address of a picture for the background. */
  picture: string
}

/** How often the progress is read (ms). */
const INTERVAL = 80
const TIP_TIME = 7000
const FADE = 450

/** Covers the page from the moment a match is picked until it can be drawn, and shows how far that is. */
export class LoadingScreen {
  private readonly root = document.getElementById('loading')!
  private readonly picture = this.root.querySelector<HTMLElement>('.loading-picture')!
  private readonly title = this.root.querySelector<HTMLElement>('.loading-title')!
  private readonly detail = this.root.querySelector<HTMLElement>('.loading-detail')!
  private readonly tip = this.root.querySelector<HTMLElement>('.loading-tip')!
  private readonly label = document.getElementById('loading-text')!
  private readonly percent = this.root.querySelector<HTMLElement>('.loading-percent')!
  private readonly bar = this.root.querySelector<HTMLElement>('.loading-bar')!

  private plan: readonly LoadingStep[] = []
  private step: LoadingStep | null = null
  /** How much of the current step is done, 0..1. */
  private measure: () => number = () => 0
  /** Never goes back, even when more turns out to be needed. */
  private shown = 0
  /** Where the bar glides to while the page is frozen. */
  private ahead = 0
  private timer = 0
  private tipTimer = 0
  private hideTimer = 0
  isOpen = false

  /** Start from zero. Without a subject, it is the page itself that loads. */
  begin(plan: readonly LoadingStep[], subject?: LoadingSubject) {
    clearTimeout(this.hideTimer)
    this.isOpen = true
    this.plan = plan
    this.step = null
    this.shown = 0
    this.ahead = 0
    this.root.style.display = ''
    this.root.classList.remove('fade-out')
    if (subject) {
      this.root.classList.add('is-match')
      this.title.textContent = subject.title
      this.detail.textContent = subject.detail
      this.picture.style.backgroundImage = `url("${subject.picture}")`
      this.nextTip(Math.floor(Math.random() * TIPS.length))
    }
    this.show()
    clearInterval(this.timer)
    this.timer = window.setInterval(() => this.show(), INTERVAL)
  }

  /** The steps before this one are done. `measure` tells how much of it is. */
  enter(step: LoadingStep, measure: () => number = () => 0) {
    this.step = step
    this.measure = measure
    this.show()
  }

  /**
   * Call before work that freezes the page for about `seconds` and can't tell how far it is. The bar
   * glides through the current step meanwhile, which the browser does without the page.
   */
  async coast(seconds: number) {
    if (!this.isOpen) return
    this.ahead = this.placeOf(0.92)
    this.bar.style.setProperty('--time', `${seconds}s`)
    this.draw()
    await this.painted()
    this.bar.style.removeProperty('--time')
  }

  /** Resolves once the current state is on the screen. */
  painted(): Promise<void> {
    return new Promise((resolve) => {
      // A page in the background gets no frames.
      const timer = setTimeout(resolve, 200)
      requestAnimationFrame(() => setTimeout(() => { clearTimeout(timer); resolve() }))
    })
  }

  /** Everything is ready: fill the bar and fade out. */
  finish() {
    if (!this.isOpen) return
    this.shown = 1
    this.draw()
    this.hide()
  }

  hide() {
    this.isOpen = false
    clearInterval(this.timer)
    clearTimeout(this.tipTimer)
    clearTimeout(this.hideTimer)
    this.root.classList.add('fade-out')
    // Out of the layout, so it can't block clicks.
    this.hideTimer = window.setTimeout(() => { this.root.style.display = 'none' }, FADE)
  }

  private show() {
    this.shown = Math.max(this.shown, this.placeOf(Math.max(0, Math.min(1, this.measure()))))
    this.draw()
  }

  /** How much of the whole plan is done when `part` of the current step is. */
  private placeOf(part: number): number {
    const { plan, step } = this
    if (!step || !plan.includes(step)) return 0
    const sum = (steps: readonly LoadingStep[]) => steps.reduce((shares, id) => shares + STEPS[id].share, 0)
    return (sum(plan.slice(0, plan.indexOf(step))) + part * STEPS[step].share) / sum(plan)
  }

  private draw() {
    const label = STEPS[this.step ?? this.plan[0]].label
    if (this.label.textContent !== label) this.label.textContent = label
    const percent = Math.round(this.shown * 100)
    this.percent.textContent = `${percent}%`
    this.bar.setAttribute('aria-valuenow', String(percent))
    this.bar.style.setProperty('--done', String(Math.max(this.shown, this.ahead)))
  }

  private nextTip(index: number) {
    this.tip.replaceChildren(...TIPS[index].split(/(\[[^\]]+\])/).map((part) => {
      if (!part.startsWith('[')) return part
      const key = document.createElement('kbd')
      key.textContent = part.slice(1, -1)
      return key
    }))
    clearTimeout(this.tipTimer)
    this.tipTimer = window.setTimeout(() => this.nextTip((index + 1) % TIPS.length), TIP_TIME)
  }
}
