import { Object3D, type BufferGeometry, type SkinnedMesh } from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CharacterAnimator } from '../character/CharacterAnimator'
import { loadCharacterAssets, type CharacterAssets } from '../character/characterAssets'
import type { CharacterDefinition } from '../character/characterRegistry'
import { findBoneByAnySuffix, findSpine, buildPlaceholderHumanoid } from '../character/rigHelpers'
import { coarseGeometry } from '../character/coarseGeometry'
import { bindStance } from '../character/locomotionBindings'
import { HandGrip } from '../character/HandGrip'
import { LegIK } from '../character/LegIK'
import { SpineAim } from '../character/SpineAim'

/**
 * A single cloned character instance for an enemy: its own scene object, bones,
 * and animator (sharing the pool's clips). This is the AI-facing equivalent of
 * `ThirdPersonCharacter` but without the FPP/camera/ledge/weapon-FSM coupling.
 */
export interface CharacterRig {
  /** Add this to the scene. */
  readonly object: Object3D
  readonly animator: CharacterAnimator
  /** Weapon attach bone (right hand) — non-null (placeholder proxy if no rig). */
  readonly rightHand: Object3D
  readonly spineAim: SpineAim
  readonly legIK: LegIK
  readonly handGrip: HandGrip
  /** Distance from object origin down to feet (capsule-bottom placement). */
  readonly feetOffset: number
  /** Draw a rougher model, for soldiers far from the player. */
  readonly setCoarse: (coarse: boolean) => void
  /** True if this is the primitive placeholder (no Mixamo assets). */
  readonly placeholder: boolean
}

/**
 * Loads the Mixamo character ONCE and hands out cloned rigs. Falls back to a
 * primitive placeholder humanoid (cloned per spawn) when no manifest is
 * available, preserving the repo's "works without assets" guarantee.
 */
export class CharacterPool {
  private assets: CharacterAssets | null = null
  /** The rougher version of each of the model's geometries. */
  private coarse = new Map<BufferGeometry, BufferGeometry>()
  private ready = false
  private characterId: string | null = null

  /** Load shared assets. Safe to call once; later calls are no-ops. Never throws —
   *  on failure the pool produces placeholder rigs. */
  async init(definition: CharacterDefinition) {
    if (this.ready && this.characterId === definition.id) return
    try {
      const assets = await loadCharacterAssets(definition)
      // A copy, because the player's soldier may come from the same assets.
      this.assets = { ...assets, baseRoot: cloneSkeleton(assets.baseRoot) }
      this.coarse = prepareForCrowds(this.assets.baseRoot)
      this.characterId = definition.id
    } catch (e) {
      console.warn('[CharacterPool] using placeholder rigs — no Mixamo assets', e)
      this.assets = null
      this.characterId = null
    }
    this.ready = true
  }

  /** Produce a new independent rig (cloned mesh + own animator). */
  spawnRig(): CharacterRig {
    if (!this.assets) return this.spawnPlaceholderRig()

    const object = cloneSkeleton(this.assets.baseRoot)
    const rightHand =
      findBoneByAnySuffix(object, ['RightHand', 'mixamorigRightHand']) ?? object

    // Before the clips move the bones out of the T-pose.
    const handGrip = new HandGrip(object)
    const animator = new CharacterAnimator(object)
    for (const [name, clip] of this.assets.clips) animator.addClip(name, clip)
    bindStance(animator, 'rifle')
    animator.setLocomotion('idle')
    // Force an immediate update on the mixer so the rig starts in the idle pose
    // instead of T-pose for the first frame.
    animator.update(0)

    return {
      object,
      animator,
      rightHand,
      spineAim: new SpineAim(findSpine(object)),
      legIK: new LegIK(object),
      handGrip,
      feetOffset: this.assets.feetOffset,
      setCoarse: this.detailSwitch(object),
      placeholder: false,
    }
  }

  private detailSwitch(object: Object3D): CharacterRig['setCoarse'] {
    const meshes: Array<[mesh: SkinnedMesh, fine: BufferGeometry, coarse: BufferGeometry]> = []
    object.traverse((node) => {
      const mesh = node as SkinnedMesh
      const coarse = mesh.isSkinnedMesh && this.coarse.get(mesh.geometry)
      if (coarse) meshes.push([mesh, mesh.geometry, coarse])
    })
    return (useCoarse) => {
      for (const [mesh, fine, coarse] of meshes) mesh.geometry = useCoarse ? coarse : fine
    }
  }

  private spawnPlaceholderRig(): CharacterRig {
    const ph = buildPlaceholderHumanoid({ skin: 0xc08457, cloth: 0x8a3b3b, withSpine: false })
    const animator = new CharacterAnimator(ph.root)
    // No clips to bind; the placeholder simply stands. Enemies still move via
    // the capsule, so the box humanoid slides along — acceptable for a fallback.
    return {
      object: ph.root,
      animator,
      rightHand: ph.rightHand,
      spineAim: new SpineAim([]),
      legIK: new LegIK(ph.root),
      handGrip: new HandGrip(ph.root),
      feetOffset: 0,
      setCoarse: () => {},
      placeholder: true,
    }
  }
}

/** Room (m) around the standing body for any pose, such as lying dead. */
const POSE_MARGIN = 1.3
/** Size (m) of the smallest detail on soldiers far away. */
const COARSE_DETAIL = 0.035

/**
 * Lets the renderer leave out soldiers nobody can see, and makes the rougher
 * geometry for those far away. Bounds are measured in the standing pose, so
 * they get room for the others.
 */
function prepareForCrowds(root: Object3D): Map<BufferGeometry, BufferGeometry> {
  const coarse = new Map<BufferGeometry, BufferGeometry>()
  root.updateMatrixWorld(true)
  root.traverse((node) => {
    const mesh = node as SkinnedMesh
    if (!mesh.isSkinnedMesh) return
    mesh.computeBoundingSphere()
    mesh.geometry.computeBoundingSphere()
    const worldScale = mesh.matrixWorld.getMaxScaleOnAxis()
    // The skeleton may scale the mesh too, so compare its size with and without it.
    const skinScale = mesh.boundingSphere.radius / mesh.geometry.boundingSphere!.radius
    coarse.set(mesh.geometry, coarseGeometry(mesh.geometry, COARSE_DETAIL / (worldScale * skinScale)))
    mesh.boundingSphere.radius += POSE_MARGIN / worldScale
    mesh.frustumCulled = true
  })
  return coarse
}
