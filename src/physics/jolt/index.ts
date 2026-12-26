/**
 * Stands in for `@dimforge/rapier3d-compat`, so that the whole game runs on
 * Jolt without knowing. It has only the functions the game uses.
 * `PHYSICS=rapier npm run dev` starts the same game with Rapier.
 */
import * as ENGINE from './engine'

export * from './engine'
export default ENGINE
