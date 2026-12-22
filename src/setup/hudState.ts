import type { CameraRig } from '../Camera'
import type { HUD, HUDFrame } from '../HUD'
import type { Player } from '../Player'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import type { TdmState } from '../modes/TdmMatch'
import { settings } from '../settings'
import { WEAPONS } from '../weapon/WeaponData'

export interface HudStateDeps {
  hud: HUD
  cam: CameraRig
  logic: WeaponLogicSystem
  player: Player
}

export interface SessionInfo {
  /** Set in team deathmatch. */
  match: TdmState | null
  kills: number
  /** Set while the player is dead. */
  death: { cause: string; time: number } | null
  /** Seconds until the player is back, in free roam. */
  respawnIn: number
}

const WEAPON_SLOTS = [
  { ...WEAPONS.ak47, key: '1' },
  { ...WEAPONS.pistol, key: '2' },
  { ...WEAPONS.knife, key: '3' },
]

function pickBanner(match: TdmState): HUDFrame['banner'] {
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

export function drawHudFrame({ hud, cam, logic, player }: HudStateDeps, fps: number, session: SessionInfo, dt: number) {
  const { match, death } = session
  const ammo = logic.ammo[logic.current]
  hud.draw(
    {
      mode: cam.mode,
      weapons: WEAPON_SLOTS,
      current: logic.current,
      ammoMag: ammo.mag,
      ammoReserve: ammo.reserve,
      magSize: logic.stats.magSize,
      reload: logic.reloadProgress,
      fps: settings.showFps ? fps : null,
      ads: cam.adsFactor,
      speed: Math.hypot(player.velocity.x, player.velocity.z),
      yaw: cam.yaw,
      health: player.hp,
      maxHealth: player.maxHp,
      kills: match ? undefined : session.kills,
      score: match
        ? {
            round: match.round,
            you: match.playerRoundWins,
            bots: match.botRoundWins,
            botsAlive: match.botsAlive,
            botsTotal: match.botsTotal,
          }
        : undefined,
      banner: match ? pickBanner(match) : undefined,
      death: death ? { ...death, respawnIn: match ? undefined : session.respawnIn } : undefined,
    },
    dt,
  )
}
