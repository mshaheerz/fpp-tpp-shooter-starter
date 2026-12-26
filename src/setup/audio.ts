import type { Vector3 } from 'three'
import type AudioManager from '../audio/AudioManager'
import { StepTracker, stepVolume } from '../audio/StepTracker'
import { stepSound } from '../audio/surfaces'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import type { Match } from '../modes/session'

/** Health at which the heartbeat starts. */
const LOW_HEALTH = 30
const HEARTBEAT_INTERVAL = 0.95
/** Metres between the sounds of crawling. */
const CRAWL_SOUND_EVERY = 0.55
/** Landing slower than this (m/s) is silent, e.g. stepping off a kerb. */
const QUIET_LANDING_SPEED = 2
const LOUD_LANDING_SPEED = 9

/** Sounds that follow from what the player is doing. Call `update` every frame. */
export function createPlayerSounds(audio: AudioManager, player: Player, scene: Scene) {
  const steps = new StepTracker()
  let wasGrounded = true
  let wasJumping = false
  let wasSliding = false
  let wasProne = false
  /** Metres crawled since the last sound of it. */
  let crawled = 0
  let previousMode = player.mode
  let fallSpeed = 0
  let heartbeatTimer = 0

  function update(dt: number, cameraPosition: Vector3, cameraForward: Vector3) {
    audio.setListener(cameraPosition, cameraForward)
    if (!player.alive) return

    const speed = Math.hypot(player.velocity.x, player.velocity.z)
    const walking = player.grounded && player.mode === 'normal' && !player.slide.active && !player.prone.active
    if (steps.update(speed, walking, dt)) {
      audio.play(stepSound(scene.surfaceBelow(player.position)), { volume: stepVolume(speed) * (player.crouching ? 0.35 : 0.8) })
    }

    // Down on the ground, over it, and up again.
    const isProne = player.prone.active
    if (isProne !== wasProne) audio.play('rustle', { volume: 1.5 })
    if (isProne && !wasProne) audio.play('landing', { volume: 0.25 })
    wasProne = isProne
    crawled = isProne && player.grounded ? crawled + speed * dt : 0
    if (crawled > CRAWL_SOUND_EVERY) {
      crawled = 0
      audio.play('rustle', { volume: 0.6 })
    }

    // Cloth and boots over the ground.
    if (player.slide.active && !wasSliding) {
      audio.play('rustle', { volume: 2 })
      audio.play('landing', { volume: 0.5 })
      audio.play('slide')
    }
    wasSliding = player.slide.active
    if (player.jumping && !wasJumping) audio.play('rustle')
    if (player.grounded && !wasGrounded && fallSpeed > QUIET_LANDING_SPEED) {
      const volume = Math.min(1, fallSpeed / LOUD_LANDING_SPEED)
      audio.play('landing', { volume })
      audio.play(stepSound(scene.surfaceBelow(player.position)), { volume })
    }
    // Grabbing a ledge and pulling up onto it.
    if (player.mode !== previousMode && player.mode !== 'normal') audio.play('rustle', { volume: 1.5 })
    fallSpeed = player.grounded ? 0 : Math.max(0, -player.velocity.y)
    wasGrounded = player.grounded
    wasJumping = player.jumping
    previousMode = player.mode

    heartbeatTimer -= dt
    if (player.hp <= LOW_HEALTH && heartbeatTimer <= 0) {
      heartbeatTimer = HEARTBEAT_INTERVAL
      audio.play('heartbeat', { volume: 1 - player.hp / (LOW_HEALTH * 1.5) })
    }
  }

  return { update }
}

/** Ticks once per second of the countdown before a round. */
export function createCountdownSound(audio: AudioManager) {
  let lastSecond = 0
  return (match: Match['state'] | null) => {
    const second = match?.phase === 'countdown' ? Math.ceil(match.timer) : 0
    if (second !== lastSecond && second > 0) audio.play('countdown')
    lastSecond = second
  }
}
