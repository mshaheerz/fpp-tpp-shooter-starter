import { Vector3 } from 'three'
import type { CameraRig } from '../Camera'
import type { HUD, HUDFrame } from '../HUD'
import type { Player } from '../Player'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import type { BattlegroundState } from '../modes/BattlegroundMatch'
import { SafeZone } from '../modes/SafeZone'
import type { Spectator } from '../modes/Spectator'
import type { Match } from '../modes/session'
import type { TdmState } from '../modes/TdmMatch'
import type { Garage } from '../vehicle/Garage'
import type { Mate, RosterEntry } from '../net/OnlineMatch'
import { settings } from '../settings'
import type { Throwing } from '../weapon/Throwing'
import { SCOPES } from '../weapon/scopes'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'

export interface HudStateDeps {
  hud: HUD
  cam: CameraRig
  logic: WeaponLogicSystem
  player: Player
  garage: Garage
  spectator: Spectator
  throwing: Throwing
}

export interface SessionInfo {
  /** Null in free roam. */
  match: Match['state'] | null
  kills: number
  smoke: HUDFrame['smoke']
  /** Set while the player is dead. */
  death: { cause: string; time: number } | null
  /** Whether the whole map is open. */
  fullMap: boolean
  /** Seconds until the player is back, in free roam. */
  respawnIn: number
  /** B lets the player pick other guns now. */
  canPickGuns: boolean
  /** Set in an online match. */
  online?: {
    mates: Mate[]
    roster: RosterEntry[]
  }
}

/** Farther than this (m), names would only be clutter. */
const TAG_RANGE = 160
const _head = new Vector3()

/** Where on the screen the names of teammates go. */
function placeTags(mates: Mate[], { three }: CameraRig): HUDFrame['tags'] {
  return mates.flatMap(({ name, position, top, isHuman }) => {
    if (position.distanceTo(three.position) > TAG_RANGE) return []
    _head.copy(position).setY(position.y + top + 0.2).project(three)
    if (_head.z > 1 || Math.abs(_head.x) > 1 || Math.abs(_head.y) > 1) return []
    return [{ name, isHuman, x: (_head.x + 1) / 2, y: (1 - _head.y) / 2 }]
  })
}

function scopeLabel({ scopes }: WeaponLogicSystem, id: WeaponId): string | undefined {
  const scope = scopes.on(id)
  return scope ? SCOPES[scope].label : undefined
}

function pickBanner(match: Match['state'], kills: number): HUDFrame['banner'] {
  if (match.notice !== undefined) return match.notice ?? undefined
  if (match.mode === 'training') return undefined
  return match.mode === 'tdm' ? tdmBanner(match) : battlegroundBanner(match, kills)
}

function battlegroundBanner({ phase, timer, total, place, winner }: BattlegroundState, kills: number): HUDFrame['banner'] {
  if (phase === 'countdown') {
    const seconds = Math.max(1, Math.ceil(timer))
    return { title: 'Battleground', detail: `Starts in ${seconds}. Be the last of ${total}`, tone: 'neutral' }
  }
  if (place === null) return undefined
  const detail = `${kills} ${kills === 1 ? 'kill' : 'kills'}`
  if (winner) return { title: `${winner} won`, detail: `You were number ${place} of ${total}, ${detail}`, tone: 'neutral' }
  if (place === 1) return { title: 'You won', detail: `Last of ${total} alive, ${detail}`, tone: 'good' }
  return { title: `Number ${place} of ${total}`, detail, tone: 'bad' }
}

/** Where the zone is, seen from `position`. */
function zoneInfo({ zone }: BattlegroundState, position: Vector3): NonNullable<HUDFrame['zone']> {
  const { x, z } = position
  const target = zone.closed ? zone.current : zone.next
  return {
    shrinking: zone.shrinking,
    closed: zone.closed,
    timer: zone.timer,
    outside: SafeZone.outside(zone.current, position) > 0,
    distance: Math.max(0, SafeZone.outside(target, position)),
    angle: Math.atan2(x - target.center.x, z - target.center.z),
  }
}

function tdmBanner(match: TdmState): HUDFrame['banner'] {
  const score = `You ${match.playerRoundWins}, bots ${match.botRoundWins}`
  switch (match.phase) {
    case 'countdown':
      return {
        title: `Round ${match.round}`,
        detail: `Starts in ${Math.max(1, Math.ceil(match.timer))}. First to ${match.roundsToWin} wins`,
        tone: 'neutral',
      }
    case 'active':
      return undefined
    default:
      return { title: match.banner, detail: score, tone: /lost/.test(match.banner) ? 'bad' : 'good' }
  }
}

/** Where on the screen the cannon of a tank points, and how far it is loaded. */
function cannonSight({ driving, gunner }: Garage, { three }: CameraRig): NonNullable<HUDFrame['driving']>['cannon'] {
  if (!driving?.kind.cannon) return undefined
  _head.copy(gunner.sight).project(three)
  return { loaded: gunner.loaded(driving), at: _head.z > 1 ? null : { x: (_head.x + 1) / 2, y: (1 - _head.y) / 2 } }
}

/** Draw the overlay, and return what it shows. */
export function drawHudFrame({ hud, cam, logic, player, garage, spectator, throwing }: HudStateDeps, fps: number, session: SessionInfo, dt: number): HUDFrame {
  const { match, death, online } = session
  const tdm = match?.mode === 'tdm' ? match : null
  const battleground = match?.mode === 'battleground' ? match : null
  const training = match?.mode === 'training' ? match : null
  const { driving, reachable } = garage
  const lacksRoom = !driving && player.prone.noRoom > 0
  const { watched, canSwitch, viewpoint } = spectator
  const respawnIn = training ? training.respawnIn : match ? undefined : session.respawnIn
  const prompt = driving ? undefined
    : lacksRoom ? (player.prone.active ? 'No room to get up here' : 'No room to lie down here')
    : battleground?.prompt ? `${battleground.isBagFull ? 'Bag is full:' : 'Pick up'} ${battleground.prompt}`
    : reachable ? `Drive ${reachable.kind.name}` : undefined
  const frame: HUDFrame = {
    mode: cam.mode,
    weapons: logic.carried.map(({ id, key }) => ({ id, key, name: WEAPONS[id].name, scope: scopeLabel(logic, id) })),
    current: logic.current,
    ammoMag: logic.loaded[logic.current],
    ammoReserve: logic.spareRounds,
    magSize: logic.stats.magSize,
    reload: logic.reloadProgress,
    fps: settings.showFps ? fps : null,
    ads: cam.adsFactor,
    scope: cam.scopeView,
    speed: Math.hypot(player.velocity.x, player.velocity.z),
    yaw: cam.yaw,
    position: viewpoint,
    fullMap: session.fullMap,
    circles: battleground && battleground.phase !== 'over' ? battleground.zone : undefined,
    health: player.hp,
    maxHealth: player.maxHp,
    armor: player.armor / player.maxArmor,
    training: training ?? undefined,
    hasSight: logic.scopes.sightOn(logic.current) !== null,
    throwables: logic.throwables,
    throwing: throwing.ready,
    countdown: throwing.countdown,
    leaning: player.wantedLean,
    smoke: session.smoke,
    kills: tdm || training ? undefined : session.kills,
    alive: battleground?.alive,
    zone: battleground && battleground.phase === 'active' ? zoneInfo(battleground, viewpoint) : undefined,
    prompt,
    promptKey: lacksRoom ? 'Z' : undefined,
    isBagFull: !driving && battleground?.isBagFull,
    vehicles: garage.places,
    mates: online?.mates.map(({ position }) => position),
    tags: online && placeTags(online.mates, cam),
    roster: online?.roster,
    watching: watched ? { name: watched.name, health: watched.health, canSwitch, respawnIn } : undefined,
    canPickGuns: session.canPickGuns,
    driving: driving ? { speed: Math.abs(driving.speed) * 3.6, health: driving.health / driving.kind.health, cannon: cannonSight(garage, cam) } : undefined,
    medkits: battleground?.medkits,
    healing: battleground?.healing ?? undefined,
    score: tdm
      ? {
          round: tdm.round,
          you: tdm.playerRoundWins,
          bots: tdm.botRoundWins,
          botsAlive: tdm.botsAlive,
          botsTotal: tdm.botsTotal,
          allies: tdm.allies,
        }
      : undefined,
    banner: match ? pickBanner(match, session.kills) : undefined,
    death: death ? { ...death, respawnIn, canWatch: canSwitch } : undefined,
  }
  hud.draw(frame, dt)
  return frame
}
