import { Color, Vector3 } from 'three'
import { isTouch } from '../common/device'
import { lerp, smooth } from '../common/math'
import { Puffs } from './Puffs'

/** Seconds that a smoke grenade hides what is behind it, and to spread and fade away. */
const TIME = 17
const SPREAD = 2.2
const FADE = 4
/** How far (m) it reaches, sideways and up. */
const RADIUS = 5.2
const HEIGHT = 3.8
/** Share of that in which nobody can see. */
const THICK = 0.8
/** Fewer on a phone, where each costs more. */
const PUFFS = isTouch ? 50 : 70
const CLOUDS = 6
/** Turning by this much each time spreads them evenly. */
const GOLDEN_ANGLE = 2.4
const GREY = new Color(0.66, 0.68, 0.69)

interface Cloud {
  /** The middle of its floor. */
  at: Vector3
  age: number
}

const _velocity = new Vector3()
const _at = new Vector3()
const _from = new Vector3()
const _along = new Vector3()
const between = (min: number, max: number) => lerp(min, max, Math.random())

/** The clouds of smoke grenades. Neither the player nor the bots see through them. */
export class Smoke {
  private readonly puffs = new Puffs(PUFFS * CLOUDS, 0.9)
  readonly object = this.puffs.object
  private clouds: Cloud[] = []

  start(at: Vector3) {
    this.clouds.push({ at: at.clone(), age: 0 })
    for (let i = 0; i < PUFFS; i++) {
      const angle = i * GOLDEN_ANGLE
      const off = Math.sqrt((i + 0.5) / PUFFS) * RADIUS * 0.9
      const drag = 1.6
      _velocity.set(Math.cos(angle) * off, (0.08 + 0.72 * ((i * 0.618) % 1)) * HEIGHT, Math.sin(angle) * off).multiplyScalar(drag)
      const delay = between(0, SPREAD * 0.6)
      _at.copy(at).y += 0.15
      this.puffs.add(_at, _velocity, {
        delay, time: TIME - delay - Math.random(), size: [0.5, between(3.4, 4.8)], color: GREY, opacity: 0.92, drag, rise: 0.02, fade: [0.5, FADE],
      })
    }
  }

  /** Whether a cloud hides `to` from someone whose eye is at `from`. */
  blocks(from: Vector3, to: Vector3): boolean {
    return this.clouds.some((cloud) => this.distanceTo(cloud, from, to) < thickness(cloud) * THICK)
  }

  /** How much of what the eye sees is smoke right around it, 0 to 1. */
  around(eye: Vector3): number {
    let most = 0
    for (const cloud of this.clouds) {
      const reach = thickness(cloud)
      if (reach > 0) most = Math.max(most, 1 - smooth(this.distanceTo(cloud, eye, eye) / reach, 0.55, 1))
    }
    return most
  }

  /** How close the line between two points comes to the middle of a cloud, where 1 is its edge. */
  private distanceTo({ at }: Cloud, from: Vector3, to: Vector3): number {
    const shape = (out: Vector3, { x, y, z }: Vector3) => out.set((x - at.x) / RADIUS, (y - at.y - HEIGHT * 0.35) / HEIGHT, (z - at.z) / RADIUS)
    shape(_from, from)
    shape(_along, to).sub(_from)
    const length = _along.lengthSq()
    const t = length > 0 ? Math.max(0, Math.min(1, -_from.dot(_along) / length)) : 0
    return _from.addScaledVector(_along, t).length()
  }

  set light(light: number) {
    this.puffs.light = light
  }

  update(dt: number) {
    this.puffs.update(dt)
    for (const cloud of this.clouds) cloud.age += dt
    this.clouds = this.clouds.filter(({ age }) => age < TIME)
  }

  clear() {
    this.clouds = []
    this.puffs.clear()
  }
}

/** 0 when it starts and ends, 1 while it hides everything. */
const thickness = ({ age }: Cloud) => smooth(age, 0.4, SPREAD) * (1 - smooth(age, TIME - FADE, TIME - 1))
