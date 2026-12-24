import { SpotLight, type PerspectiveCamera, Vector3 } from 'three'
import type AudioManager from '../audio/AudioManager'
import type { AmbienceMix } from '../audio/Surroundings'
import { setSight } from '../ai/enemyConstants'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { Vehicle } from '../vehicle/Vehicle'
import { DEFAULT_CONDITIONS, type Conditions } from './conditions'
import { Rain } from './Rain'

const TORCH = { intensity: 42, range: 75, angle: 0.4 }
const HEADLIGHTS = { intensity: 85, range: 120, angle: 0.6 }

const _forward = new Vector3()

/** The conditions a session is played in: light, sky, rain, sound, and a light to see by at night. */
export class Weather {
  current: Conditions = DEFAULT_CONDITIONS
  private readonly rain: Rain
  private readonly light = new SpotLight(0xffeccb, 0, TORCH.range, TORCH.angle, 0.6, 1)
  isTorchOn = true

  constructor(private scene: Scene, physics: PhysicsSystem, private audio: AudioManager) {
    this.rain = new Rain(physics)
    scene.add(this.rain.object)
  }

  set(conditions: Conditions) {
    this.current = conditions
    this.scene.setConditions(conditions)
    this.rain.set(conditions.rain > 0, conditions.isDark ? 0.55 : 1)
    setSight(conditions.sight)
    this.isTorchOn = true
    // In daylight it would only cost time.
    if (conditions.isDark) this.scene.three.add(this.light, this.light.target)
    else this.scene.three.remove(this.light, this.light.target)
  }

  toggleTorch() {
    if (!this.current.isDark) return
    this.isTorchOn = !this.isTorchOn
    this.audio.play('dryFire', { volume: 0.6, rate: 1.5 })
  }

  /** Background sounds in these conditions. */
  adjust(mix: AmbienceMix): AmbienceMix {
    return { ...mix, woods: (mix.woods ?? 0) * this.current.birds }
  }

  update(dt: number, camera: PerspectiveCamera, car: Vehicle | null, isAlive: boolean) {
    this.rain.update(dt, camera.position)
    this.audio.setLoop('rain', dt > 0 ? this.current.rain * (this.rain.isCovered || car ? 0.55 : 1) : 0, this.rain.isCovered || car ? 0.8 : 1)
    if (!this.current.isDark) return
    const { intensity, range, angle } = car ? HEADLIGHTS : TORCH
    this.light.intensity = this.isTorchOn && isAlive ? intensity : 0
    this.light.distance = range
    this.light.angle = angle
    if (car) {
      const [, , length] = car.kind.half
      car.placeBeside(0, 0.1, length + 0.2, this.light.position)
      car.placeBeside(0, -1.2, length + 14, this.light.target.position)
    } else {
      camera.getWorldDirection(_forward)
      // Ahead of the hands, or they would glare; below the eyes, for some shading.
      this.light.position.copy(camera.position).addScaledVector(_forward, 0.8)
      this.light.position.y -= 0.25
      this.light.target.position.copy(camera.position).addScaledVector(_forward, 12)
    }
  }

  /** Stop the sounds, for the menu. */
  silence() {
    this.audio.setLoop('rain', 0)
  }
}
