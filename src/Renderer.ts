import {
  WebGLRenderer,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene as ThreeScene,
  ACESFilmicToneMapping,
  ColorManagement,
} from 'three'
import { isDebug } from './debug/log'
import { settings, watchSettings } from './settings'

/**
 * Owns the WebGL renderer + the 2D HUD canvas overlay.
 *
 * Render targets:
 *   - 3D: WebGLRenderer at devicePixelRatio (capped at 2) for the game scene.
 *   - 2D: A separate full-window <canvas id="hud"> for crosshair / ammo text.
 */
export class Renderer {
  readonly gl: WebGLRenderer
  readonly hudCanvas: HTMLCanvasElement
  readonly hudCtx: CanvasRenderingContext2D

  constructor() {
    ColorManagement.enabled = true

    const appEl = document.getElementById('app')!
    // `ScopeRaise` needs the stencil.
    this.gl = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: true })
    // Also sets the ratio now. The HUD stays sharp.
    watchSettings(() => this.applyResolution())
    this.gl.setSize(window.innerWidth, window.innerHeight)
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = PCFSoftShadowMap
    this.gl.toneMapping = ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.0
    // Asking the driver for error messages makes it wait for every shader.
    this.gl.debug.checkShaderErrors = import.meta.env.DEV || isDebug()
    appEl.appendChild(this.gl.domElement)

    this.hudCanvas = document.getElementById('hud') as HTMLCanvasElement
    this.hudCtx = this.hudCanvas.getContext('2d')!
    this.resizeHud()

    window.addEventListener('resize', () => this.onResize())
  }

  attachCamera(camera: PerspectiveCamera) {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }

  render(scene: ThreeScene, camera: PerspectiveCamera) {
    this.gl.render(scene, camera)
  }

  private applyResolution() {
    const ratio = Math.min(2, window.devicePixelRatio) * settings.resolution
    // Setting it clears the picture, so only when it is different.
    if (ratio !== this.gl.getPixelRatio()) this.gl.setPixelRatio(ratio)
  }

  private onResize() {
    this.applyResolution()
    const w = window.innerWidth
    const h = window.innerHeight
    this.gl.setSize(w, h)
    this.resizeHud()
  }

  /** Match the display's real pixels so text and lines stay sharp. */
  private resizeHud() {
    const ratio = Math.min(2, window.devicePixelRatio)
    this.hudCanvas.width = Math.round(window.innerWidth * ratio)
    this.hudCanvas.height = Math.round(window.innerHeight * ratio)
  }

  get domElement(): HTMLCanvasElement {
    return this.gl.domElement
  }
}
