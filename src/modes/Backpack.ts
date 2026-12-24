import type { Player } from '../Player'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import type { ItemKind } from './Loot'

export const MEDKIT_HEALTH = 60
const HEAL_TIME = 2.5

/** What the player found in a battleground, and using it. */
export class Backpack {
  medkits = 0
  private healTimer = 0

  /** `heal` gives the player the health of a med kit. */
  constructor(private player: Player, private logic: WeaponLogicSystem, private heal: () => void) {}

  /** Start over with a pistol and a few rounds. */
  empty() {
    this.medkits = 0
    this.healTimer = 0
    this.logic.setLoadout({ pistol: { mag: 15, reserve: 15 } })
  }

  add(kind: ItemKind) {
    const { logic, player } = this
    if (kind === 'rifle') logic.give('ak47')
    else if (kind === 'rifleAmmo') logic.addAmmo('ak47', 30)
    else if (kind === 'pistolAmmo') logic.addAmmo('pistol', 15)
    else if (kind === 'medkit') this.medkits++
    else player.armor = player.maxArmor
  }

  /** 0..1 through using a med kit, or null. */
  get healing(): number | null {
    return this.healTimer > 0 ? 1 - this.healTimer / HEAL_TIME : null
  }

  useMedkit() {
    const { player } = this
    if (!player.alive || this.medkits <= 0 || this.healTimer > 0 || player.hp >= player.maxHp) return
    this.healTimer = HEAL_TIME
  }

  stopHealing() {
    this.healTimer = 0
  }

  update(dt: number) {
    if (this.healTimer <= 0) return
    // Shooting takes both hands.
    if (!this.player.alive || this.logic.hasJustFired) {
      this.healTimer = 0
      return
    }
    this.healTimer -= dt
    if (this.healTimer > 0) return
    this.medkits--
    this.heal()
  }
}
