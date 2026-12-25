import { Object3D, Vector3 } from 'three'
import { WEAPONS, type WeaponId } from './WeaponData'
import { createScopeModel } from './scopeModel'
import type { ScopeId } from './scopes'
import { createWeaponModel, mountWeapon } from './weaponModel'

/**
 * Owns the player's weapon models and shows one at a time in the character's
 * hand. Muzzle and ejection positions come from anchors on the model itself, so
 * effects line up in both first and third person.
 */
export class WeaponRenderer {
  private models = new Map<WeaponId, Object3D>()
  private scopes = new Map<WeaponId, ScopeId>()
  private current: WeaponId | null = null
  private hand: Object3D | null = null
  /** Increases on every equip, so a slow load can't override a newer switch. */
  private equipRequest = 0

  /** Load every weapon up front so the first switch doesn't leave empty hands. */
  async preload() {
    await Promise.all((Object.keys(WEAPONS) as WeaponId[]).map((id) => this.get(id)))
  }

  async equip(id: WeaponId, hand: Object3D, firstPerson = false) {
    const request = ++this.equipRequest
    const model = await this.get(id)
    if (request !== this.equipRequest) return

    for (const other of this.models.values()) other.visible = other === model
    const { mount, firstPersonMount } = WEAPONS[id]
    mountWeapon(model, hand, firstPerson ? { ...mount, ...firstPersonMount } : mount)
    this.current = id
    this.hand = hand
  }

  /** Put the held weapon away or back, e.g. while climbing. */
  setVisible(visible: boolean) {
    const model = this.getCurrentObject()
    if (model) model.visible = visible
  }

  /** Put a scope on a weapon, or take it off. */
  setScope(id: WeaponId, scope: ScopeId | null) {
    if ((this.scopes.get(id) ?? null) === scope) return
    if (scope) this.scopes.set(id, scope)
    else this.scopes.delete(id)
    const model = this.models.get(id)
    if (model) this.showScope(id, model)
  }

  private showScope(id: WeaponId, model: Object3D) {
    const rail = model.getObjectByName('rail')
    if (!rail) return
    rail.clear()
    const scope = this.scopes.get(id)
    if (!scope) return
    // The weapon's model is one unit long, the scope's is in metres.
    rail.scale.setScalar(1 / WEAPONS[id].mount.length)
    rail.add(createScopeModel(scope))
  }

  getMuzzleWorld(out: Vector3): Vector3 {
    return this.anchorWorld('muzzle', out)
  }

  getEjectWorld(out: Vector3): Vector3 {
    return this.anchorWorld('eject', out)
  }

  getCurrentId(): WeaponId | null {
    return this.current
  }

  getCurrentObject(): Object3D | null {
    return this.current ? this.models.get(this.current) ?? null : null
  }

  getHand(): Object3D | null {
    return this.hand
  }

  private async get(id: WeaponId): Promise<Object3D> {
    const cached = this.models.get(id)
    if (cached) return cached
    const model = await createWeaponModel(id)
    // Another caller may have finished loading the same weapon meanwhile.
    const existing = this.models.get(id)
    if (existing) return existing
    this.models.set(id, model)
    this.showScope(id, model)
    return model
  }

  private anchorWorld(name: 'muzzle' | 'eject', out: Vector3): Vector3 {
    return this.getCurrentObject()?.getObjectByName(name)?.getWorldPosition(out) ?? out
  }
}
