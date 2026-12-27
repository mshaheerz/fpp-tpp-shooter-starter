import type { Player } from '../Player'
import { ALL_SCOPES, type ScopeId } from '../weapon/scopes'
import { ALL_THROWABLES, type ThrowableId } from '../weapon/throwables'
import type { AmmoKind, WeaponId } from '../weapon/WeaponData'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import { fullCount, GUN_KINDS, isScope, isThrowable, type Item, type ItemKind } from './Loot'

export const MEDKIT_HEALTH = 60
const HEAL_TIME = 2.5

/** How much fits into the bag, and what one of each takes. Guns and what is on them are carried outside. */
const CAPACITY = 100
const ROUND_SIZE: Record<AmmoKind, number> = { rifle: 1 / 3, pistol: 1 / 5, rocket: 10 }
const MEDKIT_SIZE = 8
const SCOPE_SIZE: Record<ScopeId, number> = { x2: 3, x3: 4, x4: 5, x8: 8 }
const THROWABLE_SIZE: Record<ThrowableId, number> = { grenade: 6, smoke: 5 }
/** Rifles and launchers that someone can carry. */
const MAX_BIG_GUNS = 2

const AMMO_KINDS: Partial<Record<ItemKind, AmmoKind>> = { rifleAmmo: 'rifle', pistolAmmo: 'pistol', rocket: 'rocket' }

export interface BagItem {
  kind: ItemKind
  count: number
}

/** What is loose in the bag, the same things together. */
export function listBag({ reserve, scopes, throwables }: WeaponLogicSystem, medkits: number): BagItem[] {
  const items: BagItem[] = [
    { kind: 'rifleAmmo', count: reserve.rifle },
    { kind: 'pistolAmmo', count: reserve.pistol },
    { kind: 'rocket', count: reserve.rocket },
    { kind: 'medkit', count: medkits },
    ...ALL_THROWABLES.map((kind) => ({ kind, count: throwables[kind] })),
    ...ALL_SCOPES.map((kind) => ({ kind, count: scopes.count(kind) })),
  ]
  return items.filter(({ count }) => count > 0)
}

function sizeOf(kind: ItemKind, count: number): number {
  const ammo = AMMO_KINDS[kind]
  if (ammo) return ROUND_SIZE[ammo] * count
  if (isScope(kind)) return SCOPE_SIZE[kind] * count
  if (isThrowable(kind)) return THROWABLE_SIZE[kind] * count
  return kind === 'medkit' ? MEDKIT_SIZE * count : 0
}

/** What the player found in a battleground, and using it. */
export class Backpack {
  medkits = 0
  private healTimer = 0

  /**
   * `heal` gives the player the health of a med kit, and `layDown` puts
   * something on the ground.
   */
  constructor(
    private player: Player,
    private logic: WeaponLogicSystem,
    private heal: () => void,
    private layDown: (kind: ItemKind, count: number) => void,
  ) {}

  /** Start over with a pistol and a few rounds. */
  empty() {
    this.medkits = 0
    this.healTimer = 0
    this.logic.setLoadout({ pistol: 15 }, { pistol: 15 })
  }

  get space(): { used: number; total: number } {
    const used = listBag(this.logic, this.medkits).reduce((sum, { kind, count }) => sum + sizeOf(kind, count), 0)
    return { used, total: CAPACITY }
  }

  hasRoom({ kind, count }: Pick<Item, 'kind' | 'count'>): boolean {
    const gun = GUN_KINDS[kind]
    // Of a gun that is already there only the rounds are taken.
    const size = !gun ? sizeOf(kind, count) : this.logic.owned.has(gun) ? sizeOf(gun === 'launcher' ? 'rocket' : 'rifleAmmo', count) : 0
    // Rounding must not keep out the last box.
    return size === 0 || this.space.used + size <= CAPACITY + 0.01
  }

  add(kind: ItemKind, count = fullCount(kind)) {
    const { logic, player } = this
    const gun = GUN_KINDS[kind]
    const ammo = AMMO_KINDS[kind]
    if (gun) this.addGun(gun, count)
    else if (ammo) logic.reserve[ammo] += count
    else if (isScope(kind)) this.addScope(kind)
    else if (isThrowable(kind)) logic.throwables[kind] += count
    else if (kind === 'medkit') this.medkits++
    else player.armor = player.maxArmor
  }

  private addScope(scope: ScopeId) {
    const { scopes, owned } = this.logic
    scopes.add(scope)
    if (owned.has('sniper')) scopes.fitOwn('sniper')
  }

  /** One too many takes the place of the one in the hands. */
  private addGun(id: WeaponId, rounds: number) {
    const { logic } = this
    const carried = (Object.entries(GUN_KINDS) as Array<[ItemKind, WeaponId]>).filter(([, gun]) => logic.owned.has(gun))
    if (!logic.owned.has(id) && carried.length >= MAX_BIG_GUNS) {
      const [kind] = carried.find(([, gun]) => gun === logic.current) ?? carried[0]
      this.drop(kind)
    }
    logic.give(id, rounds)
    logic.scopes.fitOwn(id)
  }

  /** Put a gun, a box of ammunition or one of something else on the ground. */
  drop(kind: ItemKind) {
    const { logic } = this
    if (!this.player.alive) return
    const gun = GUN_KINDS[kind]
    const ammo = AMMO_KINDS[kind]
    if (gun) {
      const rounds = logic.giveUp(gun)
      if (rounds !== null) this.layDown(kind, rounds)
    } else if (ammo) {
      const rounds = Math.min(fullCount(kind), logic.reserve[ammo])
      if (rounds <= 0) return
      logic.reserve[ammo] -= rounds
      this.layDown(kind, rounds)
    } else if (isScope(kind)) {
      if (logic.scopes.remove(kind)) this.layDown(kind, 1)
    } else if (isThrowable(kind)) {
      if (logic.throwables[kind] <= 0) return
      logic.throwables[kind]--
      this.layDown(kind, 1)
    } else if (kind === 'medkit' && this.medkits > 0) {
      this.medkits--
      if (this.medkits === 0) this.stopHealing()
      this.layDown(kind, 1)
    }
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
