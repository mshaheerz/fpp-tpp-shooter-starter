import type { Vector3 } from 'three'
import { clamp, wrapAngle } from './common/math'
import type { TrainingState } from './modes/Training'
import { isTouch } from './common/device'
import { Minimap, type MinimapFrame } from './ui/Minimap'
import { drawScopeView } from './ui/scopeView'
import { SCOPES, type ScopeView, type SightId } from './weapon/scopes'
import { ALL_THROWABLES, THROWABLES, type ThrowableId } from './weapon/throwables'
import type { WeaponId } from './weapon/WeaponData'

export interface WeaponSlot {
  id: WeaponId
  key: string
  name: string
  /** Short name of the scope on it. */
  scope?: string
}

export interface HUDFrame extends Pick<MinimapFrame, 'circles' | 'vehicles' | 'mates'> {
  mode: 'FPP' | 'TPP'
  weapons: WeaponSlot[]
  current: WeaponId
  ammoMag: number
  ammoReserve: number
  magSize: number
  /** 0..1 through the reload, or null. */
  reload: number | null
  /** Show the whole map instead of the round one. */
  fullMap: boolean
  /** Shown below the map when set. */
  fps: number | null
  /** 0..1 ADS factor; shrinks the crosshair when aiming. */
  ads: number
  /** The scope the player looks through, or is about to. */
  scope: ScopeView | null
  /** Player speed (m/s); widens the crosshair. */
  speed: number
  /** Direction the camera faces, and where the player is, for the damage arrows and the map. */
  yaw: number
  position: Vector3
  health: number
  maxHealth: number
  /** 0..1 of what a vest still absorbs. */
  armor: number
  /** Players left, in a battleground. */
  alive?: number
  /** The safe zone; `distance` (m) and `angle` (world yaw) lead to the next circle. */
  zone?: { shrinking: boolean; closed: boolean; timer: number; outside: boolean; distance: number; angle: number }
  /** Set while driving: the speed (km/h) and how much of the car is left, 0..1. */
  driving?: {
    speed: number
    health: number
    /** In a tank: how far the cannon is loaded, 0..1, and where on the screen it points. */
    cannon?: { loaded: number; at: { x: number; y: number } | null }
  }
  /** What F does here. */
  prompt?: string
  /** The key it is for, when that isn't the usual one. */
  promptKey?: string
  /** There is no room for what F would pick up. */
  isBagFull?: boolean
  /** Med kits carried, in a battleground. */
  medkits?: number
  /** 0..1 while using a med kit. */
  healing?: number
  /** Whether the gun in hand has something to look through. */
  hasSight: boolean
  /** Grenades carried, and the one held ready to throw. */
  throwables: Record<ThrowableId, number>
  throwing: ThrowableId | null
  /** Seconds until the grenade in the hand blows up, and how many there were. */
  countdown: { left: number; of: number } | null
  /** Which way the player leans: 1 is right, -1 is left. */
  leaning: number
  /** How much smoke is around the eye, 0..1, and how bright it is. */
  smoke: { share: number; light: number }
  /** Kills this session. */
  kills?: number
  /** How well the shooting goes, on the training ground. */
  training?: Pick<TrainingState, 'shots' | 'hits' | 'lastHit' | 'lap'>
  /** Team deathmatch score. */
  score?: { round: number; you: number; bots: number; botsAlive: number; botsTotal: number; allies?: { alive: number; total: number } }
  /** Large message in the upper middle. */
  banner?: { title: string; detail?: string; tone: 'neutral' | 'good' | 'bad' }
  /** Remind the player that B lets them pick other guns. */
  canPickGuns?: boolean
  /** Set while the player is dead. */
  death?: { cause: string; time: number; respawnIn?: number; canWatch: boolean }
  /** Whom the player watches while out, and how much health (0..1) they have. */
  watching?: { name: string; health: number; canSwitch: boolean; respawnIn?: number }
  /** Labels above the heads of teammates: 0..1 across and down the screen. */
  tags?: Array<{ name: string; x: number; y: number; isHuman: boolean }>
  /** Shown next to the whole map, in an online match. */
  roster?: Array<{ name: string; kills: number; alive: boolean; isAlly: boolean; isYou: boolean }>
}

/** A square on the screen: its middle and its side (px). */
export interface MapBox {
  x: number
  y: number
  size: number
  opacity: number
}

export interface Kill {
  killer: string
  victim: string
  byPlayer: boolean
  ofPlayer: boolean
  /** What the killer did to the victim. */
  verb: string
}

interface FeedEntry extends Kill {
  age: number
}

const FONT = 'Bahnschrift, "DIN Condensed", "Roboto Condensed", "Arial Narrow", sans-serif'
const INK = '#0c1719'
const PANEL = 'rgba(12, 23, 25, 0.72)'
const WHITE = '#eef5f3'
const MUTED = '#a9bdbc'
/** The colour of the menus: chosen, new or good. */
const GLOW = '#3fe6c0'
/** Take care. */
const ORANGE = '#ff9150'
const RED = '#f2483d'
const BLUE = '#5fb4ff'
const GREEN = '#7fe08a'

/** Like 1:04.3 */
const lapTime = (seconds: number | null) => {
  if (seconds === null) return '-'
  const tenths = Math.floor(seconds * 10)
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`
}

/** Like 270° */
const headingOf = ({ yaw }: HUDFrame) => `${Math.round(((-yaw * 180) / Math.PI % 360 + 360) % 360) % 360}°`

const HIT_TIME = 0.16
const KILL_TIME = 0.4
const DAMAGE_ARROW_TIME = 2
/** Distance (px) of the damage arrows from the crosshair. */
const DAMAGE_ARROW_RADIUS = 150
const DAMAGE_FLASH_TIME = 0.35
const FEED_TIME = 5
/** Seconds the last hit on the training ground is shown. */
const HIT_NOTE_TIME = 2.5
const FEED_LENGTH = 4
const MARGIN = 36
/** Height of the screen that the lettering is made for. Larger letters on a phone. */
const DESIGN_HEIGHT = isTouch ? 560 : 900
/** Below the touch buttons at the top. */
const FEED_TOP = isTouch ? 88 : MARGIN
const MINIMAP_RADIUS = 98
const ROSTER_WIDTH = 330
const ROSTER_LENGTH = 18
/** `FONT` in the size and style of all lettering. */
const lettering = (size: number) => `700 condensed ${size}px ${FONT}`
/** Panels at least this high have a corner cut off, as in the menus. */
const CUT_FROM = 28
const CUT = 9

/** The in-game overlay, drawn on its own canvas above the 3D view. */
export class HUD {
  readonly minimap = new Minimap(lettering)
  /** On a phone, where on the screen (px) the player wants the map; null for nowhere. */
  mapBox: MapBox | null = null
  private hitMarker = 0
  private killMarker = 0
  private headshot = false
  private damageFlash = 0
  /** Who hit the player lately, and from where. */
  private attackers = new Map<string, { x: number; z: number; age: number }>()
  private feed: FeedEntry[] = []
  private clock = 0
  private width = 0
  private height = 0

  constructor(private ctx: CanvasRenderingContext2D, private canvas: HTMLCanvasElement) {}

  /** Confirm a hit on an enemy. */
  flashHitMarker(killed: boolean, headshot: boolean) {
    this.hitMarker = HIT_TIME
    this.headshot = headshot
    if (killed) this.killMarker = KILL_TIME
  }

  /** The player was hurt, perhaps by an attacker at `from`. */
  flashDamage(attacker?: string, from?: Vector3) {
    this.damageFlash = DAMAGE_FLASH_TIME
    if (attacker && from) this.attackers.set(attacker, { x: from.x, z: from.z, age: 0 })
  }

  addKill(kill: Kill) {
    this.feed.unshift({ ...kill, age: 0 })
    this.feed.length = Math.min(this.feed.length, FEED_LENGTH)
  }

  /** Forget everything from the previous session. */
  reset() {
    this.feed = []
    this.attackers.clear()
    this.minimap.clear()
    this.hitMarker = this.killMarker = this.damageFlash = 0
  }

  /** Show each scope once, behind the loading screen: the browser takes most of a second over the first one. */
  async prepareScopes(onProgress?: (done: number) => void) {
    const { ctx, canvas } = this
    let shown = 0
    // Half shown on the way there is drawn in another way than fully shown.
    const views = (Object.keys(SCOPES) as SightId[]).flatMap((id) => [{ id, progress: 0.75 }, { id, progress: 1 }])
    for (const view of views) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      drawScopeView(ctx, canvas.width, canvas.height, view)
      // A page in the background gets no frames, so don't wait for one forever.
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 300)
        requestAnimationFrame(() => { clearTimeout(timer); resolve() })
      })
      onProgress?.(++shown / views.length)
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }

  draw(frame: HUDFrame, dt = 0) {
    const { ctx, canvas } = this
    this.advance(dt)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // Laid out for one height of screen and scaled to fit others.
    const scale = Math.max(canvas.height / DESIGN_HEIGHT, canvas.width / 2600)
    ctx.scale(scale, scale)
    this.width = canvas.width / scale
    this.height = canvas.height / scale

    this.drawSmoke(frame.smoke)
    if (frame.scope) drawScopeView(ctx, this.width, this.height, frame.scope)
    this.drawVignette(frame)
    if (frame.tags) this.drawTags(frame.tags)
    this.drawFeed()
    if (frame.score) this.drawScore(frame.score)
    else if (frame.kills !== undefined) this.drawKills(frame.kills, frame.alive)
    if (frame.training) this.drawTraining(frame.training)
    if (frame.zone) this.drawZone(frame.zone, frame.yaw)
    this.drawMinimap(frame)

    if (frame.watching) {
      this.drawWatching(frame.watching)
    } else if (frame.death) {
      this.drawDeath(frame.death)
    } else {
      // The scope has its own.
      if (!frame.driving && !(frame.scope && frame.scope.progress > 0.3)) this.drawCrosshair(frame)
      if (frame.driving?.cannon) this.drawCannonSight(frame.driving.cannon)
      if (!frame.driving || frame.driving.cannon) this.drawHitMarker()
      this.drawDamageArrows(frame)
      // On a phone the touch controls show it.
      if (!isTouch) this.drawHealth(frame)
      this.drawHands(frame)
      if (frame.driving) this.drawDashboard(frame.driving, frame)
      else if (!isTouch) this.drawWeapons(frame)
    }
    if (frame.canPickGuns && !isTouch) {
      // Above the list of guns, which the dead don't see.
      const list = frame.death || frame.watching || frame.driving ? 0 : 110 + frame.weapons.length * 34
      this.keyHint('B', 'Change guns', this.width - MARGIN - 82, this.height - MARGIN - 20 - list)
    }
    if (frame.banner) this.drawBanner(frame.banner)
    if (frame.fullMap) this.drawFullMap(frame)
    if (frame.fullMap && frame.roster) this.drawRoster(frame.roster)
  }

  private advance(dt: number) {
    this.clock += dt
    this.minimap.update(dt)
    this.hitMarker = Math.max(0, this.hitMarker - dt)
    this.killMarker = Math.max(0, this.killMarker - dt)
    this.damageFlash = Math.max(0, this.damageFlash - dt)
    for (const [id, attacker] of this.attackers) {
      attacker.age += dt
      if (attacker.age >= DAMAGE_ARROW_TIME) this.attackers.delete(id)
    }
    for (const entry of this.feed) entry.age += dt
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
    for (const [color, width] of [['rgba(12, 23, 25, 0.6)', 4], [WHITE, 2]] as const) {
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
  }

  private drawHitMarker() {
    const { ctx } = this
    const cx = this.width / 2
    const cy = this.height / 2
    if (this.hitMarker <= 0 && this.killMarker <= 0) return
    const killed = this.killMarker > 0
    const left = killed ? this.killMarker / KILL_TIME : this.hitMarker / HIT_TIME
    const inner = killed ? 9 + (1 - left) * 8 : 8
    ctx.globalAlpha = Math.min(1, left * 1.6)
    const thickness = killed || this.headshot ? 3.5 : 2.5
    const length = this.headshot ? 13 : 9
    for (const [color, width] of [['rgba(12, 23, 25, 0.6)', thickness + 2], [killed ? RED : this.headshot ? ORANGE : WHITE, thickness]] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        ctx.moveTo(cx + x * inner, cy + y * inner)
        ctx.lineTo(cx + x * (inner + length), cy + y * (inner + length))
      }
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  /** Red arrows around the crosshair pointing at everyone who just hit the player. */
  private drawDamageArrows({ yaw, position }: HUDFrame) {
    const { ctx } = this
    for (const { x, z, age } of this.attackers.values()) {
      const angle = Math.atan2(position.x - x, position.z - z)
      // Jumps outward on each hit.
      const push = 14 * Math.max(0, 1 - age / 0.18)
      const radius = DAMAGE_ARROW_RADIUS + push
      ctx.save()
      ctx.translate(this.width / 2, this.height / 2)
      // Straight ahead is the top of the ring; positive yaw turns left.
      ctx.rotate(-wrapAngle(angle - yaw))
      ctx.globalAlpha = Math.min(1, (1 - age / DAMAGE_ARROW_TIME) * 2)
      for (const [color, width] of [['rgba(12, 23, 25, 0.55)', 11], [RED, 7]] as const) {
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.arc(0, 0, radius, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3)
        ctx.stroke()
      }
      this.arrow(0, -radius - 18, 15, 0, RED)
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  /** The clouds themselves leave out what is right in front of the eye. */
  private drawSmoke({ share, light }: HUDFrame['smoke']) {
    if (share <= 0.01) return
    const grey = [168, 173, 176].map((value) => Math.round(value * light))
    this.ctx.fillStyle = `rgba(${grey.join(', ')}, ${share * 0.93})`
    this.ctx.fillRect(0, 0, this.width, this.height)
  }

  private drawVignette({ health, maxHealth, death, zone }: HUDFrame) {
    const { ctx } = this
    const low = death ? 0 : clamp(1 - health / maxHealth / 0.35, 0, 1)
    const pulse = 0.75 + 0.25 * Math.sin(this.clock * 6)
    const strength = Math.max((this.damageFlash / DAMAGE_FLASH_TIME) * 0.5, low * 0.55 * pulse, zone?.outside && !death ? 0.3 : 0)
    if (strength <= 0.01) return
    const cx = this.width / 2
    const cy = this.height / 2
    const edge = ctx.createRadialGradient(cx, cy, cy * 0.7, cx, cy, Math.hypot(cx, cy))
    edge.addColorStop(0, 'rgba(170, 20, 10, 0)')
    edge.addColorStop(1, `rgba(170, 20, 10, ${strength})`)
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, this.width, this.height)
  }

  // ── Map ───────────────────────────────────────────────────────────────────

  private drawMinimap(frame: HUDFrame) {
    if (isTouch) {
      if (this.mapBox) this.drawPlacedMap(this.mapBox, frame)
      return
    }
    const cx = MARGIN + MINIMAP_RADIUS
    const bottom = MARGIN + MINIMAP_RADIUS * 2
    this.minimap.draw(this.ctx, cx, MARGIN + MINIMAP_RADIUS, MINIMAP_RADIUS, frame)
    this.panel(cx - 38, bottom + 16, 70, 28, PANEL)
    this.text(headingOf(frame), cx + 2, bottom + 31, 20, WHITE, 'center')
    if (frame.fps !== null) this.text(`${frame.fps} fps`, MARGIN, bottom + 31, 16, MUTED)
  }

  private drawPlacedMap(box: MapBox, frame: HUDFrame) {
    const pixel = this.width / innerWidth
    const [x, y, half] = [box.x * pixel, box.y * pixel, (box.size / 2) * pixel]
    this.ctx.globalAlpha = box.opacity
    this.minimap.draw(this.ctx, x, y, half, frame, true)
    // Above the letter for south.
    this.panel(x - 24, y + half - 32, 48, 20, PANEL)
    this.text(headingOf(frame), x + 1, y + half - 21, 16, WHITE, 'center')
    this.ctx.globalAlpha = 1
    if (frame.fps !== null) this.text(`${frame.fps} fps`, x - half, y + half + 14, 16, MUTED)
  }

  private drawFullMap(frame: HUDFrame) {
    const size = Math.min(this.width - (frame.roster ? ROSTER_WIDTH * 2 + 40 : 0), this.height) * 0.8
    this.ctx.fillStyle = 'rgba(12, 23, 25, 0.55)'
    this.ctx.fillRect(0, 0, this.width, this.height)
    this.minimap.drawFull(this.ctx, this.width / 2, this.height / 2, size, frame)
    this.text('N', this.width / 2, this.height / 2 - size / 2 + 24, 32, GLOW, 'center')
  }

  /** Everyone in the match on the left, teammates first. */
  private drawRoster(roster: NonNullable<HUDFrame['roster']>) {
    const { ctx } = this
    const shown = roster.slice(0, ROSTER_LENGTH)
    const row = 33
    let y = this.height / 2 - (shown.length * row) / 2
    this.text('Kills', MARGIN + ROSTER_WIDTH - 12, y - 16, 18, MUTED, 'right')
    for (const { name, kills, alive, isAlly, isYou } of shown) {
      ctx.globalAlpha = alive ? 1 : 0.5
      this.panel(MARGIN, y, ROSTER_WIDTH, row - 4, INK)
      this.panel(MARGIN, y, 6, row - 4, isAlly ? GREEN : RED)
      this.text(name, MARGIN + 24, y + 16, 21, isYou ? GLOW : WHITE)
      if (!alive) this.text('Out', MARGIN + ROSTER_WIDTH - 70, y + 16, 17, MUTED, 'right')
      this.text(String(kills), MARGIN + ROSTER_WIDTH - 12, y + 16, 21, WHITE, 'right')
      y += row
    }
    ctx.globalAlpha = 1
  }

  // ── Corners ───────────────────────────────────────────────────────────────

  private drawHealth({ health, maxHealth, armor }: HUDFrame) {
    const { ctx } = this
    const left = clamp(health / maxHealth, 0, 1)
    const color = left <= 0.25 ? RED : left <= 0.5 ? ORANGE : WHITE
    const bottom = this.height - MARGIN
    this.panel(MARGIN, bottom - 66, 344, 66, PANEL)
    this.text(String(Math.ceil(health)), MARGIN + 28, bottom - 31, 50, color)

    if (armor > 0) {
      this.panel(MARGIN + 130, bottom - 82, 198, 10, PANEL)
      this.panel(MARGIN + 130, bottom - 82, 198 * armor, 10, BLUE)
    }

    const segments = 10
    const x = MARGIN + 122
    const width = 18
    for (let i = 0; i < segments; i++) {
      const filled = clamp(left * segments - i, 0, 1)
      const at = x + i * (width + 2)
      this.panel(at, bottom - 44, width, 22, 'rgba(238, 245, 243, 0.18)')
      if (filled <= 0) continue
      ctx.globalAlpha = filled
      this.panel(at, bottom - 44, width, 22, color)
      ctx.globalAlpha = 1
    }
  }

  private drawCountdown({ left, of }: { left: number; of: number }, x: number, y: number) {
    const { ctx } = this
    const color = left < of * 0.4 ? RED : WHITE
    const radius = 34
    ctx.lineWidth = 6
    ctx.strokeStyle = PANEL
    ctx.fillStyle = PANEL
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (left / of))
    ctx.stroke()
    this.text(left.toFixed(1), x, y + 1, 30, color, 'center')
  }

  /** Picking up and healing. */
  private drawHands({ prompt, promptKey, isBagFull, medkits = 0, healing, throwing, countdown }: HUDFrame) {
    const cx = this.width / 2
    if (countdown) this.drawCountdown(countdown, cx, this.height * 0.3)
    if (throwing && !isTouch) this.edgedText(countdown ? 'Let go to throw' : 'Hold the key or the left button, and let go to throw. Right click puts it away', cx, this.height * 0.72, 21, WHITE)
    if (prompt && !isTouch) this.keyHint(promptKey ?? (isBagFull ? 'B' : 'F'), prompt, cx, this.height * 0.64)
    // What can be done has a button there.
    else if (prompt && (promptKey || isBagFull)) this.edgedText(prompt, cx, this.height * 0.64, 23, WHITE)
    if (healing !== undefined) {
      const y = this.height * 0.72
      this.text('Using med kit', cx, y, 21, WHITE, 'center')
      this.panel(cx - 110, y + 18, 220, 8, PANEL)
      this.panel(cx - 110, y + 18, 220 * healing, 8, GLOW)
    }
    if (medkits <= 0 || isTouch) return
    const bottom = this.height - MARGIN
    this.panel(MARGIN + 370, bottom - 66, 118, 66, PANEL)
    this.text(String(medkits), MARGIN + 398, bottom - 31, 40, WHITE)
    this.text('Med kit', MARGIN + 432, bottom - 44, 16, WHITE)
    this.text('H', MARGIN + 432, bottom - 22, 17, GLOW)
  }

  /** A key in a bright box and what it does, centred on `cx`. */
  private keyHint(key: string, label: string, cx: number, y: number) {
    const width = this.measure(label, 23) + 76
    this.panel(cx - width / 2, y - 18, width, 36, PANEL)
    this.panel(cx - width / 2, y - 18, 36, 36, GLOW)
    this.text(key, cx - width / 2 + 21, y + 1, 22, INK, 'center')
    this.text(label, cx - width / 2 + 54, y + 1, 23, WHITE)
  }

  private drawWeapons({ weapons, current, ammoMag, ammoReserve, magSize, reload, throwables, throwing }: HUDFrame) {
    const right = this.width - MARGIN
    const bottom = this.height - MARGIN
    let left = right - 250
    for (const id of ALL_THROWABLES) {
      if (throwables[id] <= 0) continue
      left -= 124
      const isHeld = throwing === id
      this.panel(left, bottom - 66, 116, 66, isHeld ? GLOW : PANEL)
      this.text(String(throwables[id]), left + 16, bottom - 31, 36, isHeld ? INK : WHITE)
      this.text(THROWABLES[id].name, left + 42, bottom - 44, 16, isHeld ? INK : WHITE)
      this.text(THROWABLES[id].key.slice(3), left + 42, bottom - 22, 17, isHeld ? INK : GLOW)
    }
    const melee = magSize === 0

    this.panel(right - 250, bottom - 66, 250, 66, PANEL)
    if (melee) {
      this.text('Knife', right - 24, bottom - 31, 38, WHITE, 'right')
    } else {
      const low = ammoMag <= magSize * 0.25
      this.text(String(ammoReserve), right - 24, bottom - 27, 26, MUTED, 'right')
      this.text(String(ammoMag), right - 82, bottom - 31, 50, low ? RED : WHITE, 'right')
      const width = 218
      this.panel(right - 236, bottom - 6, width, 4, 'rgba(238, 245, 243, 0.18)')
      const filled = reload ?? ammoMag / magSize
      if (filled > 0) this.panel(right - 236, bottom - 6, width * filled, 4, reload !== null || !low ? GLOW : RED)
      const note = reload !== null ? 'Reloading' : ammoMag === 0 ? (ammoReserve > 0 ? 'Press R' : 'Empty') : ''
      if (note) this.text(note, right - 224, bottom - 31, 20, ORANGE)
    }

    weapons.forEach(({ id, key, name, scope }, i) => {
      const y = bottom - 80 - (weapons.length - i) * 34
      const held = id === current
      this.panel(right - 142, y, 142, 30, held ? GLOW : PANEL)
      if (scope) this.text(scope, right - 126, y + 16, 17, held ? INK : GLOW)
      this.text(name, right - 40, y + 16, 19, held ? INK : WHITE, 'right')
      this.text(key, right - 14, y + 16, 17, held ? INK : MUTED, 'right')
    })
  }

  /** A dot where the player looks, and a ring that shows where the cannon points and fills while it is loaded. */
  private drawCannonSight({ loaded, at }: NonNullable<NonNullable<HUDFrame['driving']>['cannon']>) {
    const { ctx } = this
    ctx.fillStyle = WHITE
    ctx.beginPath()
    ctx.arc(this.width / 2, this.height / 2, 2, 0, Math.PI * 2)
    ctx.fill()
    if (!at) return
    const [x, y] = [at.x * this.width, at.y * this.height]
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(12, 23, 25, 0.55)'
    ctx.beginPath()
    ctx.arc(x, y, 17, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 2
    ctx.strokeStyle = loaded < 1 ? GLOW : WHITE
    ctx.beginPath()
    ctx.arc(x, y, 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(loaded, 0, 1))
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]]) {
      ctx.moveTo(x + dx * 17, y + dy * 17)
      ctx.lineTo(x + dx * 25, y + dy * 25)
    }
    ctx.stroke()
  }

  private drawDashboard({ speed, health, cannon }: NonNullable<HUDFrame['driving']>, you: HUDFrame) {
    // The pedals are on the right of a phone.
    const right = isTouch ? this.width / 2 + 195 : this.width - MARGIN
    const bottom = this.height - (isTouch ? 12 : MARGIN)
    this.panel(right - 250, bottom - 66, 250, 66, PANEL)
    this.text('km/h', right - 24, bottom - 27, 24, MUTED, 'right')
    this.text(String(Math.round(speed)), right - 82, bottom - 31, 50, WHITE, 'right')
    this.panel(right - 236, bottom - 6, 218, 4, 'rgba(238, 245, 243, 0.18)')
    this.panel(right - 236, bottom - 6, 218 * clamp(health, 0, 1), 4, health < 0.4 ? RED : GLOW)
    if (isTouch) {
      const share = clamp(you.health / you.maxHealth, 0, 1)
      const color = share <= 0.25 ? RED : share <= 0.5 ? ORANGE : WHITE
      const left = right - 390
      this.panel(left, bottom - 66, 132, 66, PANEL)
      this.text('Health', left + 14, bottom - 52, 17, MUTED)
      this.text(String(Math.ceil(you.health)), left + 14, bottom - 26, 38, color)
      this.panel(left + 14, bottom - 6, 104, 4, 'rgba(238, 245, 243, 0.18)')
      this.panel(left + 14, bottom - 6, 104 * share, 4, color)
      return
    }
    this.keyHint('F', 'Get out', right - 80, bottom - 96)
    if (!cannon) return
    this.text('Left button: cannon', right, bottom - 128, 17, MUTED, 'right')
    this.text('Right button: machine gun', right, bottom - 150, 17, MUTED, 'right')
  }

  private drawFeed() {
    const { ctx } = this
    const right = this.width - MARGIN
    this.feed.forEach(({ killer, victim, verb, byPlayer, ofPlayer, age }, i) => {
      ctx.globalAlpha = clamp((FEED_TIME - age) / 0.6, 0, 1)
      const y = FEED_TOP + i * 36
      const victimWidth = this.measure(victim, 21)
      const killerWidth = this.measure(killer, 21)
      const width = victimWidth + killerWidth + this.measure(verb, 17) + 72
      this.panel(right - width, y, width, 31, PANEL)
      if (byPlayer) this.panel(right - width, y, 5, 31, GLOW)
      this.text(victim, right - 18, y + 16, 21, byPlayer ? '#ff9385' : WHITE, 'right')
      this.text(verb, right - 32 - victimWidth, y + 16, 17, MUTED, 'right')
      this.text(killer, right - width + 22, y + 16, 21, ofPlayer ? '#ff9385' : WHITE)
    })
    ctx.globalAlpha = 1
  }

  private drawKills(kills: number, alive?: number) {
    let cx = this.width / 2
    if (alive !== undefined) {
      this.panel(cx - 158, MARGIN - 8, 148, 42, PANEL)
      this.text('Alive', cx - 134, MARGIN + 14, 21, MUTED)
      this.text(String(alive), cx - 32, MARGIN + 13, 30, WHITE, 'right')
      cx += 84
    }
    this.panel(cx - 74, MARGIN - 8, 148, 42, PANEL)
    this.text('Kills', cx - 50, MARGIN + 14, 21, MUTED)
    this.text(String(kills), cx + 52, MARGIN + 13, 30, WHITE, 'right')
  }

  /** Shots and hits so far, and what the last hit did. */
  private drawTraining({ shots, hits, lastHit, lap }: NonNullable<HUDFrame['training']>) {
    const { ctx } = this
    const cx = this.width / 2
    const share = shots > 0 ? `${Math.round((hits / shots) * 100)}%` : '-'
    const counts = lap
      ? [['Lap', lapTime(lap.time)], ['Last', lapTime(lap.last)], ['Best', lapTime(lap.best)]]
      : [['Shots', String(shots)], ['Hits', String(hits)], ['Accuracy', share]]
    if (lap?.isCut) this.text("You left out a part of the track, so this lap doesn't count", cx, MARGIN + 56, 21, ORANGE, 'center')
    for (const [i, [label, value]] of counts.entries()) {
      const x = cx + (i - 1) * 176 - 82
      this.panel(x, MARGIN - 8, 164, 42, PANEL)
      this.text(label, x + 22, MARGIN + 14, 19, MUTED)
      this.text(value, x + 150, MARGIN + 13, 27, WHITE, 'right')
    }
    if (!lastHit || lastHit.age > HIT_NOTE_TIME) return
    ctx.globalAlpha = clamp((HIT_NOTE_TIME - lastHit.age) / 0.4, 0, 1)
    const parts = [lastHit.what, `${Math.round(lastHit.damage)} damage`, `${Math.round(lastHit.distance)} m`]
    const y = this.height * 0.58
    const width = 3 * 132
    this.panel(cx - width / 2 - 12, y - 18, width + 18, 36, PANEL)
    parts.forEach((part, i) => this.text(part, cx + (i - 1) * 132, y + 1, 21, i === 0 && lastHit.isBest ? GLOW : WHITE, 'center'))
    ctx.globalAlpha = 1
  }

  /** When the zone shrinks, and which way to go while outside the next circle. */
  private drawZone({ shrinking, closed, timer, outside, distance, angle }: NonNullable<HUDFrame['zone']>, yaw: number) {
    const cx = this.width / 2
    const y = MARGIN + 62
    const seconds = Math.ceil(timer)
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    const status = closed ? 'No safe zone left' : shrinking ? `Zone shrinking ${clock}` : `Zone shrinks in ${clock}`
    this.text(status, cx, y, 21, shrinking ? ORANGE : WHITE, 'center')
    if (closed || distance <= 0) return
    const label = `${outside ? 'Outside the zone. ' : ''}Safe zone ${Math.ceil(distance)} m`
    const width = this.measure(label, 21) + 78
    this.panel(cx - width / 2, y + 18, width, 36, outside ? RED : PANEL)
    this.text(label, cx - width / 2 + 54, y + 37, 21, WHITE)
    this.arrow(cx - width / 2 + 28, y + 36, 11, -wrapAngle(angle - yaw), outside ? WHITE : GLOW)
  }

  /** You on the left, bots on the right, and a mark for each bot still alive. */
  private drawScore({ round, you, bots, botsAlive, botsTotal, allies }: NonNullable<HUDFrame['score']>) {
    const cx = this.width / 2
    const top = MARGIN - 12
    this.panel(cx - 216, top, 140, 48, PANEL)
    this.panel(cx + 76, top, 140, 48, PANEL)
    this.panel(cx - 74, top, 148, 48, WHITE)
    this.text(allies ? 'Allies' : 'You', cx - 190, top + 25, allies ? 18 : 21, MUTED)
    this.text(String(you), cx - 98, top + 25, 36, WHITE, 'right')
    this.text(String(bots), cx + 102, top + 25, 36, '#ff9385')
    this.text(allies ? 'Enemies' : 'Bots', cx + 194, top + 25, allies ? 18 : 21, MUTED, 'right')
    this.text(`Round ${round}`, cx, top + 25, 25, INK, 'center')
    if (allies) {
      this.drawMarks(cx - 146, top + 58, allies.alive, allies.total, GREEN)
      this.drawMarks(cx + 146, top + 58, botsAlive, botsTotal, RED)
    } else {
      this.drawMarks(cx, top + 58, botsAlive, botsTotal, RED)
    }
  }

  /** One mark for each soldier, filled while alive. */
  private drawMarks(cx: number, y: number, alive: number, total: number, color: string) {
    const step = Math.min(22, 220 / total)
    for (let i = 0; i < total; i++) {
      this.panel(cx + (i - total / 2) * step, y, step - 5, 11, i < alive ? color : 'rgba(12, 23, 25, 0.5)')
    }
  }

  /** Teammates' names above their heads, seen through walls. */
  private drawTags(tags: NonNullable<HUDFrame['tags']>) {
    for (const { name, x, y, isHuman } of tags) {
      const cx = x * this.width
      const bottom = y * this.height
      this.arrow(cx, bottom - 6, 6, Math.PI, GREEN)
      const size = isHuman ? 20 : 16
      this.edgedText(name, cx, bottom - 24, size, isHuman ? WHITE : GREEN)
    }
  }

  private drawWatching({ name, health, canSwitch, respawnIn }: NonNullable<HUDFrame['watching']>) {
    const cx = this.width / 2
    const y = this.height - MARGIN - 92
    const width = Math.max(260, this.measure(name, 30) + 150)
    this.panel(cx - width / 2, y, width, 48, PANEL)
    this.text('Watching', cx - width / 2 + 24, y + 25, 21, MUTED)
    this.text(name, cx + width / 2 - 20, y + 24, 30, WHITE, 'right')
    this.panel(cx - width / 2, y + 50, width, 7, PANEL)
    this.panel(cx - width / 2, y + 50, width * health, 7, health > 0.35 ? GREEN : RED)
    const hints = [...(canSwitch && !isTouch ? ['Click: next', 'Right click: previous'] : []), respawnIn === undefined ? (isTouch ? '' : 'Esc: leave') : `Back in ${Math.max(1, Math.ceil(respawnIn))}`]
    this.edgedText(hints.join('     '), cx, y + 80, 21, WHITE)
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  private drawBanner({ title, detail, tone }: NonNullable<HUDFrame['banner']>) {
    const cx = this.width / 2
    const y = this.height * 0.24
    const width = this.measure(title, 64) + 120
    const color = tone === 'good' ? GLOW : tone === 'bad' ? RED : WHITE
    this.panel(cx - width / 2, y, width, 84, color)
    this.text(title, cx, y + 45, 64, tone === 'bad' ? WHITE : INK, 'center')
    if (!detail) return
    const detailWidth = this.measure(detail, 25) + 56
    this.panel(cx - detailWidth / 2 - 14, y + 88, detailWidth, 40, PANEL)
    this.text(detail, cx - 14, y + 109, 25, WHITE, 'center')
  }

  private drawDeath({ cause, time, respawnIn, canWatch }: NonNullable<HUDFrame['death']>) {
    const { ctx } = this
    const shown = clamp(time / 0.8, 0, 1)
    const cx = this.width / 2
    const y = this.height * 0.75
    const shade = ctx.createLinearGradient(0, this.height * 0.45, 0, this.height)
    shade.addColorStop(0, 'rgba(12, 23, 25, 0)')
    shade.addColorStop(1, `rgba(12, 23, 25, ${0.9 * shown})`)
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, this.width, this.height)

    ctx.globalAlpha = shown
    this.text('You died', cx, y, 104, RED, 'center')
    this.text(cause, cx, y + 72, 30, WHITE, 'center')
    const hints = [
      ...(respawnIn === undefined ? [] : [`Back in ${Math.max(1, Math.ceil(respawnIn))}`]),
      ...(canWatch ? [isTouch ? 'Tap the arrows to watch the others' : 'Click to watch the others'] : []),
    ]
    this.text(hints.join('     '), cx, y + 122, 25, MUTED, 'center')
    ctx.globalAlpha = 1
  }

  // ── Drawing helpers ───────────────────────────────────────────────────────

  /** A filled box. Larger ones lack their lower right corner. */
  private panel(x: number, y: number, width: number, height: number, color: string) {
    const { ctx } = this
    const cut = height >= CUT_FROM && width > height ? CUT : 0
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + width, y)
    ctx.lineTo(x + width, y + height - cut)
    ctx.lineTo(x + width - cut, y + height)
    ctx.lineTo(x, y + height)
    ctx.fill()
  }

  /** An arrow head pointing up, turned clockwise by `turn`. */
  private arrow(x: number, y: number, size: number, turn: number, color: string) {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(turn)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, -size)
    ctx.lineTo(size * 0.8, size * 0.8)
    ctx.lineTo(0, size * 0.35)
    ctx.lineTo(-size * 0.8, size * 0.8)
    ctx.fill()
    ctx.restore()
  }

  private setFont(size: number) {
    this.ctx.font = lettering(size)
  }

  private measure(text: string, size: number): number {
    this.setFont(size)
    return this.ctx.measureText(text).width
  }

  /** Centred, with a dark edge that keeps it readable against the sky. */
  private edgedText(text: string, x: number, y: number, size: number, color: string) {
    const { ctx } = this
    this.setFont(size)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(12, 23, 25, 0.75)'
    ctx.strokeText(text, x, y)
    this.text(text, x, y, size, color, 'center')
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
