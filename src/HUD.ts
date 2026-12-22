import { clamp, wrapAngle } from './common/math'
import type { WeaponId } from './weapon/WeaponData'

export interface WeaponSlot {
  id: WeaponId
  key: string
  name: string
}

export interface HUDFrame {
  mode: 'FPP' | 'TPP'
  weapons: WeaponSlot[]
  current: WeaponId
  ammoMag: number
  ammoReserve: number
  magSize: number
  /** 0..1 through the reload, or null. */
  reload: number | null
  /** Shown in the corner when set. */
  fps: number | null
  /** 0..1 ADS factor; shrinks the crosshair when aiming. */
  ads: number
  /** Player speed (m/s); widens the crosshair. */
  speed: number
  /** Direction the camera faces, for the damage arcs. */
  yaw: number
  health: number
  maxHealth: number
  /** Kills this session, shown in free roam. */
  kills?: number
  /** Team deathmatch score. */
  score?: { round: number; you: number; bots: number; botsAlive: number; botsTotal: number }
  /** Large message in the upper middle. */
  banner?: { title: string; detail?: string; tone: 'neutral' | 'good' | 'bad' }
  /** Set while the player is dead. */
  death?: { cause: string; time: number; respawnIn?: number }
}

interface FeedEntry {
  killer: string
  victim: string
  byPlayer: boolean
  age: number
}

const FONT = 'Bahnschrift, "DIN Condensed", "Roboto Condensed", "Arial Narrow", sans-serif'
const NAVY = '#16202f'
const PANEL = 'rgba(22, 32, 47, 0.72)'
const WHITE = '#f6f8fb'
const MUTED = '#b9c6d8'
const YELLOW = '#ffc233'
const RED = '#e8432f'

const HIT_TIME = 0.16
const KILL_TIME = 0.4
const DAMAGE_ARC_TIME = 1.2
const DAMAGE_FLASH_TIME = 0.35
const FEED_TIME = 5
const FEED_LENGTH = 4
const MARGIN = 36
/** Sideways lean of the panels, matching the italic type. */
const SLANT = 0.2

/** The in-game overlay, drawn on its own canvas above the 3D view. */
export class HUD {
  private hitMarker = 0
  private killMarker = 0
  private damageFlash = 0
  /** World direction each recent hit came from. */
  private damageArcs: Array<{ angle: number; age: number }> = []
  private feed: FeedEntry[] = []
  private clock = 0
  private width = 0
  private height = 0

  constructor(private ctx: CanvasRenderingContext2D, private canvas: HTMLCanvasElement) {}

  /** Confirm a hit on an enemy. */
  flashHitMarker(killed: boolean) {
    this.hitMarker = HIT_TIME
    if (killed) this.killMarker = KILL_TIME
  }

  /** The player was hurt; `angle` is the world yaw toward the attacker. */
  flashDamage(angle?: number) {
    this.damageFlash = DAMAGE_FLASH_TIME
    if (angle !== undefined) this.damageArcs.push({ angle, age: 0 })
  }

  addKill(killer: string, victim: string, byPlayer: boolean) {
    this.feed.unshift({ killer, victim, byPlayer, age: 0 })
    this.feed.length = Math.min(this.feed.length, FEED_LENGTH)
  }

  /** Forget everything from the previous session. */
  reset() {
    this.feed = []
    this.damageArcs = []
    this.hitMarker = this.killMarker = this.damageFlash = 0
  }

  draw(frame: HUDFrame, dt = 0) {
    const { ctx, canvas } = this
    this.advance(dt)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // Laid out for a 900 px high screen and scaled to fit others.
    const scale = Math.max(canvas.height / 900, canvas.width / 2600)
    ctx.scale(scale, scale)
    this.width = canvas.width / scale
    this.height = canvas.height / scale

    this.drawVignette(frame)
    this.drawFeed()
    if (frame.score) this.drawScore(frame.score)
    else if (frame.kills !== undefined) this.drawKills(frame.kills)
    if (frame.fps !== null) this.text(`${frame.fps} fps`, MARGIN, MARGIN, 16, MUTED)

    if (frame.death) {
      this.drawDeath(frame.death)
    } else {
      this.drawCrosshair(frame)
      this.drawDamageArcs(frame.yaw)
      this.drawHealth(frame)
      this.drawWeapons(frame)
    }
    if (frame.banner) this.drawBanner(frame.banner)
  }

  private advance(dt: number) {
    this.clock += dt
    this.hitMarker = Math.max(0, this.hitMarker - dt)
    this.killMarker = Math.max(0, this.killMarker - dt)
    this.damageFlash = Math.max(0, this.damageFlash - dt)
    for (const arc of this.damageArcs) arc.age += dt
    for (const entry of this.feed) entry.age += dt
    this.damageArcs = this.damageArcs.filter(({ age }) => age < DAMAGE_ARC_TIME)
    this.feed = this.feed.filter(({ age }) => age < FEED_TIME)
  }

  // ── Centre of the screen ──────────────────────────────────────────────────

  private drawCrosshair({ ads, speed }: HUDFrame) {
    const { ctx } = this
    const cx = this.width / 2
    const cy = this.height / 2
    const gap = 5 + (1 - ads) * Math.min(speed, 6) * 1.6
    const arm = 9 * (1 - ads)
    // A dark edge keeps it visible against bright walls and sky.
    for (const [color, width] of [['rgba(22, 32, 47, 0.6)', 4], [WHITE, 2]] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(cx + x * gap, cy + y * gap)
        ctx.lineTo(cx + x * (gap + arm), cy + y * (gap + arm))
      }
      ctx.stroke()
      ctx.fillStyle = color
      ctx.fillRect(cx - width / 2, cy - width / 2, width, width)
    }

    if (this.hitMarker <= 0 && this.killMarker <= 0) return
    const killed = this.killMarker > 0
    const left = killed ? this.killMarker / KILL_TIME : this.hitMarker / HIT_TIME
    const inner = killed ? 9 + (1 - left) * 8 : 8
    ctx.globalAlpha = Math.min(1, left * 1.6)
    ctx.strokeStyle = killed ? RED : WHITE
    ctx.lineWidth = killed ? 3.5 : 2.5
    ctx.beginPath()
    for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      ctx.moveTo(cx + x * inner, cy + y * inner)
      ctx.lineTo(cx + x * (inner + 9), cy + y * (inner + 9))
    }
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  /** Red arcs around the crosshair pointing at whoever is shooting. */
  private drawDamageArcs(yaw: number) {
    const { ctx } = this
    ctx.lineWidth = 9
    ctx.strokeStyle = RED
    for (const { angle, age } of this.damageArcs) {
      // Straight ahead is the top of the ring; positive yaw turns left.
      const direction = -Math.PI / 2 - wrapAngle(angle - yaw)
      ctx.globalAlpha = 1 - age / DAMAGE_ARC_TIME
      ctx.beginPath()
      ctx.arc(this.width / 2, this.height / 2, 120, direction - 0.28, direction + 0.28)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  private drawVignette({ health, maxHealth, death }: HUDFrame) {
    const { ctx } = this
    const low = death ? 0 : clamp(1 - health / maxHealth / 0.35, 0, 1)
    const pulse = 0.75 + 0.25 * Math.sin(this.clock * 6)
    const strength = Math.max((this.damageFlash / DAMAGE_FLASH_TIME) * 0.5, low * 0.55 * pulse)
    if (strength <= 0.01) return
    const cx = this.width / 2
    const cy = this.height / 2
    const edge = ctx.createRadialGradient(cx, cy, cy * 0.7, cx, cy, Math.hypot(cx, cy))
    edge.addColorStop(0, 'rgba(170, 20, 10, 0)')
    edge.addColorStop(1, `rgba(170, 20, 10, ${strength})`)
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, this.width, this.height)
  }

  // ── Corners ───────────────────────────────────────────────────────────────

  private drawHealth({ health, maxHealth }: HUDFrame) {
    const { ctx } = this
    const left = clamp(health / maxHealth, 0, 1)
    const color = left <= 0.25 ? RED : left <= 0.5 ? YELLOW : WHITE
    const bottom = this.height - MARGIN
    this.panel(MARGIN, bottom - 66, 344, 66, PANEL)
    this.text(String(Math.ceil(health)), MARGIN + 28, bottom - 31, 50, color)

    const segments = 10
    const x = MARGIN + 122
    const width = 18
    for (let i = 0; i < segments; i++) {
      const filled = clamp(left * segments - i, 0, 1)
      const at = x + i * (width + 2)
      this.panel(at, bottom - 44, width, 22, 'rgba(246, 248, 251, 0.18)')
      if (filled <= 0) continue
      ctx.globalAlpha = filled
      this.panel(at, bottom - 44, width, 22, color)
      ctx.globalAlpha = 1
    }
  }

  private drawWeapons({ weapons, current, ammoMag, ammoReserve, magSize, reload }: HUDFrame) {
    const right = this.width - MARGIN
    const bottom = this.height - MARGIN
    const melee = magSize === 0

    this.panel(right - 250, bottom - 66, 250, 66, PANEL)
    if (melee) {
      this.text('Knife', right - 24, bottom - 31, 38, WHITE, 'right')
    } else {
      const low = ammoMag <= magSize * 0.25
      this.text(String(ammoReserve), right - 24, bottom - 27, 26, MUTED, 'right')
      this.text(String(ammoMag), right - 82, bottom - 31, 50, low ? RED : WHITE, 'right')
      const width = 218
      this.panel(right - 236, bottom - 6, width, 4, 'rgba(246, 248, 251, 0.18)')
      const filled = reload ?? ammoMag / magSize
      if (filled > 0) this.panel(right - 236, bottom - 6, width * filled, 4, reload !== null || !low ? YELLOW : RED)
      const note = reload !== null ? 'Reloading' : ammoMag === 0 ? (ammoReserve > 0 ? 'Press R' : 'Empty') : ''
      if (note) this.text(note, right - 224, bottom - 31, 20, YELLOW)
    }

    weapons.forEach(({ id, key, name }, i) => {
      const y = bottom - 80 - (weapons.length - i) * 34
      const held = id === current
      this.panel(right - 142, y, 142, 30, held ? YELLOW : PANEL)
      this.text(name, right - 40, y + 16, 19, held ? NAVY : WHITE, 'right')
      this.text(key, right - 14, y + 16, 17, held ? NAVY : MUTED, 'right')
    })
  }

  private drawFeed() {
    const { ctx } = this
    const right = this.width - MARGIN
    this.feed.forEach(({ killer, victim, byPlayer, age }, i) => {
      ctx.globalAlpha = clamp((FEED_TIME - age) / 0.6, 0, 1)
      const y = MARGIN + i * 36
      const victimWidth = this.measure(victim, 21)
      const killerWidth = this.measure(killer, 21)
      const width = victimWidth + killerWidth + 104
      this.panel(right - width, y, width, 31, PANEL)
      if (byPlayer) this.panel(right - width, y, 5, 31, YELLOW)
      this.text(victim, right - 18, y + 16, 21, byPlayer ? '#ff9385' : WHITE, 'right')
      this.text('shot', right - 32 - victimWidth, y + 16, 17, MUTED, 'right')
      this.text(killer, right - width + 22, y + 16, 21, byPlayer ? WHITE : '#ff9385')
    })
    ctx.globalAlpha = 1
  }

  private drawKills(kills: number) {
    const cx = this.width / 2
    this.panel(cx - 74, MARGIN - 8, 148, 42, PANEL)
    this.text('Kills', cx - 50, MARGIN + 14, 21, MUTED)
    this.text(String(kills), cx + 52, MARGIN + 13, 30, WHITE, 'right')
  }

  /** You on the left, bots on the right, and a mark for each bot still alive. */
  private drawScore({ round, you, bots, botsAlive, botsTotal }: NonNullable<HUDFrame['score']>) {
    const cx = this.width / 2
    const top = MARGIN - 12
    this.panel(cx - 216, top, 140, 48, PANEL)
    this.panel(cx + 76, top, 140, 48, PANEL)
    this.panel(cx - 74, top, 148, 48, WHITE)
    this.text('You', cx - 190, top + 25, 21, MUTED)
    this.text(String(you), cx - 98, top + 25, 36, WHITE, 'right')
    this.text(String(bots), cx + 102, top + 25, 36, '#ff9385')
    this.text('Bots', cx + 190, top + 25, 21, MUTED, 'right')
    this.text(`Round ${round}`, cx, top + 25, 25, NAVY, 'center')
    const step = Math.min(22, 220 / botsTotal)
    for (let i = 0; i < botsTotal; i++) {
      const x = cx + (i - botsTotal / 2) * step
      this.panel(x, top + 58, step - 5, 11, i < botsAlive ? RED : 'rgba(22, 32, 47, 0.5)')
    }
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  private drawBanner({ title, detail, tone }: NonNullable<HUDFrame['banner']>) {
    const cx = this.width / 2
    const y = this.height * 0.24
    const width = this.measure(title, 64) + 120
    const color = tone === 'good' ? YELLOW : tone === 'bad' ? RED : WHITE
    this.panel(cx - width / 2, y, width, 84, color)
    this.text(title, cx, y + 45, 64, tone === 'bad' ? WHITE : NAVY, 'center')
    if (!detail) return
    const detailWidth = this.measure(detail, 25) + 56
    this.panel(cx - detailWidth / 2 - 14, y + 88, detailWidth, 40, PANEL)
    this.text(detail, cx - 14, y + 109, 25, WHITE, 'center')
  }

  private drawDeath({ cause, time, respawnIn }: NonNullable<HUDFrame['death']>) {
    const { ctx } = this
    const shown = clamp(time / 0.8, 0, 1)
    const cx = this.width / 2
    const y = this.height * 0.75
    const shade = ctx.createLinearGradient(0, this.height * 0.45, 0, this.height)
    shade.addColorStop(0, 'rgba(22, 32, 47, 0)')
    shade.addColorStop(1, `rgba(22, 32, 47, ${0.9 * shown})`)
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, this.width, this.height)

    ctx.globalAlpha = shown
    this.text('You died', cx, y, 104, RED, 'center')
    this.text(cause, cx, y + 72, 30, WHITE, 'center')
    if (respawnIn !== undefined) {
      this.text(`Back in ${Math.max(1, Math.ceil(respawnIn))}`, cx, y + 122, 25, MUTED, 'center')
    }
    ctx.globalAlpha = 1
  }

  // ── Drawing helpers ───────────────────────────────────────────────────────

  /** A filled box leaning to the right. */
  private panel(x: number, y: number, width: number, height: number, color: string) {
    const { ctx } = this
    const lean = height * SLANT
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x + lean, y)
    ctx.lineTo(x + width + lean, y)
    ctx.lineTo(x + width, y + height)
    ctx.lineTo(x, y + height)
    ctx.fill()
  }

  private setFont(size: number) {
    this.ctx.font = `italic 700 condensed ${size}px ${FONT}`
  }

  private measure(text: string, size: number): number {
    this.setFont(size)
    return this.ctx.measureText(text).width
  }

  private text(text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left') {
    const { ctx } = this
    this.setFont(size)
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }
}
