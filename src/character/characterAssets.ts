import {
  AnimationClip,
  AnimationMixer,
  Box3,
  Mesh,
  Object3D,
  SkinnedMesh,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { CharacterDefinition } from './characterRegistry'
import { lightPlayer } from '../light/playerLight'
import { noteDownload } from '../setup/downloads'
import { buildKnifeClips } from './knifeClips'
import { findBoneByAnySuffix } from './rigHelpers'

/**
 * Loaded-once character assets. The skinned base mesh is kept as a TEMPLATE; the
 * pool clones it (via SkeletonUtils) per spawn. AnimationClips are immutable
 * track data and are SHARED across every clone's mixer — `clipAction` binds them
 * to whatever skeleton the mixer is rooted on, by bone name, so one clip drives
 * the player and all enemies without copying.
 *
 * The player and the enemy pool both load through here, so they animate the same.
 */
export interface CharacterAssets {
  /** Template skinned root (already rescaled). Clone this — never add it to the scene directly. */
  baseRoot: Object3D
  /** logical name → processed clip (shared). */
  clips: Map<string, AnimationClip>
  /** Distance from the GLB origin down to the soles (for capsule-bottom placement). */
  feetOffset: number
}

/** Hip height of the rig the clips were made on, standing in its bind pose. */
const CLIP_RIG_HIPS = 1.037
/** Hip height (clip units) at which the feet leave and touch the ground in a jump. */
const JUMP_HIPS = 1.02
/** Hip height (clip units) while hanging still from a ledge. */
const HANG_HIPS = 1.22

/**
 * Make a clip's hip movement fit this rig and leave travel to the game.
 *
 * Forward and sideways movement always comes from physics, so X/Z are zeroed.
 * Height is scaled from the clip's rig to this one, otherwise rigs with other
 * units float or sink. The jump arc, hang height and pull-up come from the game
 * too, so for those clips only the movement on top of that is kept.
 */
function fitHipsTrack(name: string, clip: AnimationClip, bindHipsY: number) {
  const scale = bindHipsY / CLIP_RIG_HIPS
  const fitHeight = (y: number) => {
    if (name === 'ledge_climb_up') return bindHipsY
    if (name.startsWith('ledge_')) return bindHipsY + (y - HANG_HIPS) * scale
    if (/jump|falling/.test(name)) return Math.min(y, JUMP_HIPS) * scale
    return y * scale
  }
  for (const track of clip.tracks) {
    if (!/Hips\.position$/i.test(track.name)) continue
    for (let i = 0; i < track.values.length; i += 3) {
      track.values[i] = 0
      track.values[i + 1] = fitHeight(track.values[i + 1])
      track.values[i + 2] = 0
    }
  }
}

/** Clips where the feet are never flat on the ground, or the body lies down. */
const UNGROUNDED = /^(ledge_|falling|death|dying)/

/**
 * Shift each clip's hips so its lowest foot position matches the idle stance.
 * The clips were made on slightly different stances, which would otherwise push
 * the feet a few centimetres into the floor.
 */
function alignFeet(root: Object3D, clips: Map<string, AnimationClip>) {
  const toes = ['LeftToeBase', 'RightToeBase'].map((name) => findBoneByAnySuffix(root, [name]))
  const hipsParent = findBoneByAnySuffix(root, ['Hips'])?.parent
  const idle = clips.get('idle')
  if (!idle || !hipsParent) return

  const mixer = new AnimationMixer(root)
  const position = new Vector3()
  const lowestToe = (clip: AnimationClip) => {
    const action = mixer.clipAction(clip).play()
    let lowest = Infinity
    const samples = 24
    for (let i = 0; i < samples; i++) {
      action.time = (clip.duration * i) / samples
      mixer.update(0)
      for (const toe of toes) if (toe) lowest = Math.min(lowest, toe.getWorldPosition(position).y)
    }
    action.stop()
    // Shifting the track afterwards only takes effect on a fresh action.
    mixer.uncacheClip(clip)
    return lowest
  }

  const ground = lowestToe(idle)
  const scale = hipsParent.getWorldScale(new Vector3()).y
  for (const [name, clip] of clips) {
    if (clip === idle || UNGROUNDED.test(name)) continue
    const shift = (ground - lowestToe(clip)) / scale
    const track = clip.tracks.find((t) => /Hips\.position$/i.test(t.name))
    if (!track || !Number.isFinite(shift)) continue
    for (let i = 1; i < track.values.length; i += 3) track.values[i] += shift
  }
}

/** Height of the lowest skin vertex above the rig's origin in a clip's first frame. */
function measureSoles(root: Object3D, clip: AnimationClip): number {
  const mixer = new AnimationMixer(root)
  mixer.clipAction(clip).play()
  mixer.update(0)
  root.updateMatrixWorld(true)
  const vertex = new Vector3()
  let lowest = Infinity
  root.traverse((o) => {
    const mesh = o as SkinnedMesh
    if (!mesh.isSkinnedMesh) return
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld)
      lowest = Math.min(lowest, vertex.y)
    }
  })
  // Puts the rig back in its bind pose.
  mixer.stopAllAction()
  return lowest
}

const loadedCharacters = new Map<string, Promise<CharacterAssets>>()

/**
 * Load the Mixamo base mesh + every animation clip once. Returns a template to
 * clone from. Throws if the base mesh can't be loaded (caller falls back to the
 * placeholder humanoid).
 */
export function loadCharacterAssets(definition: CharacterDefinition): Promise<CharacterAssets> {
  let assets = loadedCharacters.get(definition.id)
  if (!assets) {
    assets = loadFiles(definition)
    // Let a failed download be tried again.
    assets.catch(() => loadedCharacters.delete(definition.id))
    loadedCharacters.set(definition.id, assets)
  }
  return assets
}

async function loadFiles(definition: CharacterDefinition): Promise<CharacterAssets> {
  const loader = new GLTFLoader()
  const baseGltf = await loader.loadAsync(definition.base, noteDownload(definition.base))
  const baseRoot = baseGltf.scene
  baseRoot.traverse((o) => {
    if ((o as Mesh).isMesh) {
      const m = o as Mesh
      m.castShadow = true
      m.receiveShadow = true
      if ((m as SkinnedMesh).isSkinnedMesh) m.frustumCulled = false
    }
  })

  lightPlayer(baseRoot)

  // Normalize differently-authored rigs to the same gameplay height.
  baseRoot.updateMatrixWorld(true)
  const bbox = new Box3().setFromObject(baseRoot)
  const rawHeight = bbox.max.y - bbox.min.y
  if (rawHeight > 0.0001) {
    const normalizedScale = definition.targetHeight ? definition.targetHeight / rawHeight : 1
    const scale = normalizedScale * (definition.scaleMultiplier ?? 1)
    baseRoot.scale.multiplyScalar(scale)
    baseRoot.updateMatrixWorld(true)
    bbox.setFromObject(baseRoot)
  }
  const bindHipsY =
    findBoneByAnySuffix(baseRoot, ['Hips', 'mixamorigHips'])?.position.y ?? 0

  const clips = new Map<string, AnimationClip>()
  const entries = Object.entries(definition.animations)
  const loaded = await Promise.all(
    entries.map(async ([name, path]) => {
      try {
        const gltf = await loader.loadAsync(path)
        const clip: AnimationClip | undefined =
          gltf.animations.find((c) => c && c.tracks && c.tracks.length > 0) ?? gltf.animations[0]
        if (clip && clip.tracks && clip.tracks.length > 0) return [name, clip] as const
      } catch (e) {
        console.warn('[characterAssets] failed to load anim', name, path, e)
      }
      return [name, null] as const
    }),
  )
  for (const [name, clip] of loaded) {
    if (!clip) continue
    fitHipsTrack(name, clip, bindHipsY)
    clips.set(name, clip)
  }

  alignFeet(baseRoot, clips)
  // On a copy, because posing it moves the bones.
  for (const [name, clip] of buildKnifeClips(cloneSkeleton(baseRoot))) clips.set(name, clip)

  // The bind pose points the toes down, so measure the feet standing in idle.
  const idle = clips.get('idle')
  const soles = idle ? measureSoles(baseRoot, idle) : bbox.min.y
  const feetOffset = -(Number.isFinite(soles) ? soles : bbox.min.y) + (definition.groundOffset ?? 0)

  return { baseRoot, clips, feetOffset }
}
