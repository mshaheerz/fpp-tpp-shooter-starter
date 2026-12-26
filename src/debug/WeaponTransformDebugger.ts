import { MathUtils, Object3D } from 'three'
import { WEAPONS, type WeaponId, type WeaponMount } from '../weapon/WeaponData'
import { mountWeapon } from '../weapon/weaponModel'
import type { WeaponRenderer } from '../weapon/WeaponRenderer'

/** Live editor for how the held weapon sits in the hand (`WeaponStats.mount`). */
export class WeaponTransformDebugger {
  private root: HTMLDivElement
  private title: HTMLDivElement
  private output: HTMLPreElement
  private currentId: WeaponId | null = null
  private currentObject: Object3D | null = null
  private running = true
  private readonly inputs: Record<string, HTMLInputElement> = {}

  constructor(private weapons: WeaponRenderer) {
    document.getElementById('__weapon_debugger')?.remove()
    this.root = document.createElement('div')
    this.root.id = '__weapon_debugger'
    this.root.style.cssText = [
      'position:fixed',
      'top:12px',
      // Beside the debug menu.
      'right:354px',
      'width:320px',
      'max-height:75vh',
      'overflow:auto',
      'padding:10px',
      'background:rgba(12,14,18,0.92)',
      'color:#e8edf2',
      'font:12px/1.35 monospace',
      'border:1px solid #2b3240',
      'border-radius:8px',
      'z-index:99999',
      'box-shadow:0 10px 30px rgba(0,0,0,0.35)',
    ].join(';')

    const heading = document.createElement('div')
    heading.textContent = 'Weapon Debugger (F8 hide/show)'
    heading.style.cssText = 'font-weight:700;margin-bottom:8px'
    this.root.appendChild(heading)

    this.title = document.createElement('div')
    this.title.textContent = 'Current: none'
    this.title.style.cssText = 'margin-bottom:8px;color:#98a4b8'
    this.root.appendChild(this.title)

    this.root.appendChild(this.createField('palmX', 'Palm X (m)', 0.01))
    this.root.appendChild(this.createField('palmY', 'Palm Y (m)', 0.01))
    this.root.appendChild(this.createField('palmZ', 'Palm Z (m)', 0.01))
    this.root.appendChild(this.createField('rotX', 'Rot X (deg)', 0.5))
    this.root.appendChild(this.createField('rotY', 'Rot Y (deg)', 0.5))
    this.root.appendChild(this.createField('rotZ', 'Rot Z (deg)', 0.5))
    this.root.appendChild(this.createField('length', 'Length (m)', 0.01))

    const actions = document.createElement('div')
    actions.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-top:8px'
    actions.appendChild(this.button('Reset', () => this.reset()))
    actions.appendChild(this.button('Copy', () => this.copyOutput()))
    this.root.appendChild(actions)

    this.output = document.createElement('pre')
    this.output.style.cssText = 'margin-top:10px;padding:8px;background:#0a0d12;border-radius:6px;white-space:pre-wrap'
    this.root.appendChild(this.output)

    document.body.appendChild(this.root)
    window.addEventListener('keydown', this.onKeyDown)
    requestAnimationFrame(this.updateLoop)
  }

  dispose() {
    this.running = false
    window.removeEventListener('keydown', this.onKeyDown)
    this.root.remove()
  }

  private updateLoop = () => {
    if (!this.running) return
    const id = this.weapons.getCurrentId()
    const obj = this.weapons.getCurrentObject()
    if (id !== this.currentId || obj !== this.currentObject) {
      this.currentId = id
      this.currentObject = obj
      this.title.textContent = `Current: ${id ?? 'none'}`
      this.reset()
    }
    requestAnimationFrame(this.updateLoop)
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code !== 'F8') return
    this.root.style.display = this.root.style.display === 'none' ? 'block' : 'none'
  }

  private createField(key: string, label: string, step: number): HTMLDivElement {
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:5px'
    const l = document.createElement('label')
    l.textContent = label
    l.style.cssText = 'flex:1;color:#b6c2d6'
    const input = document.createElement('input')
    input.type = 'number'
    input.value = '0'
    input.step = String(step)
    input.style.cssText =
      'width:120px;background:#131a24;color:#e8edf2;border:1px solid #364054;border-radius:4px;padding:4px 6px'
    input.addEventListener('input', () => this.apply())
    this.inputs[key] = input
    row.appendChild(l)
    row.appendChild(input)
    return row
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.style.cssText =
      'background:#1f2b3d;color:#edf3ff;border:1px solid #3d4f6c;border-radius:4px;padding:6px 8px;cursor:pointer'
    b.addEventListener('click', onClick)
    return b
  }

  private num(key: string): number {
    return Number(this.inputs[key].value) || 0
  }

  private setNum(key: string, value: number) {
    this.inputs[key].value = String(value)
  }

  /** The current weapon's mount with the values from the panel. */
  private editedMount(id: WeaponId): WeaponMount {
    return {
      ...WEAPONS[id].mount,
      length: Math.max(0.01, this.num('length')),
      palm: [this.num('palmX'), this.num('palmY'), this.num('palmZ')],
      rotation: [
        MathUtils.degToRad(this.num('rotX')),
        MathUtils.degToRad(this.num('rotY')),
        MathUtils.degToRad(this.num('rotZ')),
      ],
    }
  }

  private apply() {
    const hand = this.weapons.getHand()
    if (!this.currentId || !this.currentObject || !hand) return
    const mount = this.editedMount(this.currentId)
    mountWeapon(this.currentObject, hand, mount)
    const list = (values: readonly number[]) => `[${values.map((v) => round(v, 3)).join(', ')}]`
    this.output.textContent = [
      `length: ${round(mount.length, 3)},`,
      `palm: ${list(mount.palm)},`,
      `rotation: ${list(mount.rotation)},`,
    ].join('\n')
  }

  /** Load the values from WeaponData.ts into the panel. */
  private reset() {
    if (!this.currentId) return
    const { length, palm, rotation } = WEAPONS[this.currentId].mount
    this.setNum('length', length)
    ;['palmX', 'palmY', 'palmZ'].forEach((key, i) => this.setNum(key, palm[i]))
    ;['rotX', 'rotY', 'rotZ'].forEach((key, i) => this.setNum(key, round(MathUtils.radToDeg(rotation[i]), 2)))
    this.apply()
  }

  private copyOutput() {
    const text = this.output.textContent ?? ''
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text)
    }
  }
}

function round(n: number, d: number) {
  const f = Math.pow(10, d)
  return Math.round(n * f) / f
}
