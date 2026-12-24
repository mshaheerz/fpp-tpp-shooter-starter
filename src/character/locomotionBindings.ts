import type { CharacterAnimator, JumpTimes, LocomotionBindings, LocomotionState } from './CharacterAnimator'

export type WeaponStance = 'rifle' | 'pistol' | 'knife'

/** Clips for each state in order of preference; the first one loaded is used. */
type ClipChoices = Partial<Record<LocomotionState, string[]>>

const RIFLE: ClipChoices = {
  idle: ['idle'],
  walk: ['walk_forward'],
  run: ['run_forward'],
  strafeL: ['strafe_left'],
  strafeR: ['strafe_right'],
  back: ['walk_backward'],
  // There is no rifle clip for this, so the run plays in reverse.
  runBack: ['run_forward'],
  jump: ['rifle_jump_in_place'],
  jumpRun: ['jump_forward', 'rifle_jump_in_place'],
  crouchIdle: ['crouch_idle', 'idle'],
  crouchWalk: ['crouch_walk_forward', 'walk_forward'],
  crouchStrafeL: ['crouch_strafe_left', 'strafe_left'],
  crouchStrafeR: ['crouch_strafe_right', 'strafe_right'],
  ledge: ['ledge_idle'],
  ledgeShimmyL: ['ledge_shimmy_left', 'ledge_idle'],
  ledgeShimmyR: ['ledge_shimmy_right', 'ledge_idle'],
}

/**
 * Ground speed (m/s) at which each clip's feet don't slide, measured from the
 * planted foot on the 1.8 m rigs. Negative means the clip moves backward.
 */
const STRIDE_SPEEDS: Record<string, number> = {
  walk_forward: 1.7,
  run_forward: 4.2,
  walk_backward: -0.95,
  strafe_left: 2.65,
  strafe_right: 3.15,
  crouch_walk_forward: 1.2,
  crouch_strafe_left: 2,
  crouch_strafe_right: 2,
  pistol_walk_forward: 2.5,
  pistol_run_forward: 4.8,
  pistol_walk_backward: -1.3,
  pistol_run_backward: -3.1,
  pistol_strafe_left: 2,
  pistol_strafe_right: 2.35,
  ledge_shimmy_left: 0.27,
  ledge_shimmy_right: 0.27,
}

/** When (s) the feet leave the ground, touch down, and finish recovering. */
const JUMP_TIMES: Record<string, JumpTimes> = {
  rifle_jump_in_place: [0.64, 1.07, 1.8],
  jump_forward: [0.12, 0.54, 0.8],
  pistol_jump: [0.8, 1.36, 1.85],
}

/** Clips tried before the rifle ones when another weapon is held. */
const STANCE_OVERRIDES: Record<WeaponStance, ClipChoices> = {
  rifle: {},
  pistol: {
    idle: ['pistol_idle'],
    walk: ['pistol_walk_forward'],
    run: ['pistol_run_forward'],
    strafeL: ['pistol_strafe_left'],
    strafeR: ['pistol_strafe_right'],
    back: ['pistol_walk_backward'],
    runBack: ['pistol_run_backward'],
    jump: ['pistol_jump'],
    jumpRun: ['pistol_jump'],
    crouchIdle: ['pistol_crouch_idle'],
  },
  knife: {
    // The arms come from `knife_hold`; these give a stance that faces forward.
    idle: ['pistol_idle'],
    crouchIdle: ['pistol_crouch_idle'],
  },
}

/**
 * Bind the movement and jump clips that match the held weapon.
 */
export function bindStance(animator: CharacterAnimator, stance: WeaponStance) {
  const firstLoaded = (names: string[]) => names.find((name) => animator.hasClip(name))

  const bindings: LocomotionBindings = {}
  for (const [state, fallback] of Object.entries(RIFLE) as Array<[LocomotionState, string[]]>) {
    const clip = firstLoaded([...(STANCE_OVERRIDES[stance][state] ?? []), ...fallback])
    if (clip) bindings[state] = clip
  }
  animator.bindLocomotion(bindings, STRIDE_SPEEDS, JUMP_TIMES)
}
