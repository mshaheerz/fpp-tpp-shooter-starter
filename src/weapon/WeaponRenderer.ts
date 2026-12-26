import { Euler, MathUtils, Object3D, Quaternion, Vector3 } from 'three'
import { WEAPONS, type WeaponId, type WeaponMount } from './WeaponData'
import { createScopeModel } from './scopeModel'
import type { ScopeId } from './scopes'
import { createWeaponModel, mountWeapon } from './weaponModel'

/** How far the bolt's handle turns up (radians) and slides back (metres of the real rifle). */
const BOLT_TURN = 1.3
const BOLT_SLIDE = 0.085
/** How the gun leans in the hands meanwhile: over to the left, and muzzle up (radians). */
const BOLT_LEAN = 0.16
const BOLT_RISE = 0.05

const _tilt = new Quaternion()
const _tiltEuler = new Euler()
/** 0 before `from`, 1 after `to`, and smooth between them. */
const ease = (x: number, from: number, to: number) => MathUtils.smoothstep(x, from, to)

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
  private mount: WeaponMount | null = null
  /** Working the bolt: how long ago that began, may be before 0, and how long it takes (s). */
  private bolt: { model: Object3D; age: number; time: number } | null = null

  /** Load every weapon up front so the first switch doesn't leave empty hands. */
  async preload() {
    await Promise.all((Object.keys(WEAPONS) as WeaponId[]).map((id) => this.get(id)))
  }

  async equip(id: WeaponId, hand: Object3D, firstPerson = false) {
    const request = ++this.equipRequest
    const model = await this.get(id)
    if (request !== this.equipRequest) return

    for (const other of this.models.values()) other.visible = other === model
    this.restBolt()
    const { mount, firstPersonMount } = WEAPONS[id]
    this.mount = firstPerson ? { ...mount, ...firstPersonMount } : mount
    mountWeapon(model, hand, this.mount)
    this.current = id
    this.hand = hand
  }

  /** Open and close the bolt of the weapon in the hands within `time` seconds, `delay` seconds from now. */
  workBolt(time: number, delay = 0) {
    this.restBolt()
    const model = this.getCurrentObject()
    if (model) this.bolt = { model, age: -delay, time }
  }

  /** Move the bolt; call every frame. */
  update(dt: number) {
    if (!this.bolt) return
    this.bolt.age += dt
    const t = this.bolt.age / this.bolt.time
    if (t >= 1) this.restBolt()
    else if (t > 0) this.poseBolt(this.bolt.model, t)
  }

  private restBolt() {
    if (this.bolt) this.poseBolt(this.bolt.model, 0)
    this.bolt = null
  }

  /** `t` goes from 0 to 1: handle up, back, forward again and down. */
  private poseBolt(model: Object3D, t: number) {
    const bolt = model.getObjectByName('bolt')
    const handle = model.getObjectByName('bolt_handle')
    if (!bolt || !handle || !this.hand || !this.mount) return
    bolt.userData.restX ??= bolt.position.x
    bolt.position.x = bolt.userData.restX - BOLT_SLIDE * (ease(t, 0.2, 0.45) - ease(t, 0.55, 0.8))
    handle.rotation.x = -BOLT_TURN * (ease(t, 0, 0.2) - ease(t, 0.8, 1))
    const lean = ease(t, 0, 0.3) - ease(t, 0.7, 1)
    mountWeapon(model, this.hand, this.mount, _tilt.setFromEuler(_tiltEuler.set(-BOLT_LEAN * lean, 0, BOLT_RISE * lean)))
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
