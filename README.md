# FPP + TPP Browser FPS Starter

A Three.js + Rapier + TypeScript starter inspired by the NotStrike template, with
**both first-person and third-person views** toggleable on a key. Built for the
browser (~953 KB gzipped first load, with maps lazy-loaded) using a Mixamo-rigged humanoid for the TPP
character.

```
npm install
npm run dev
```

Open http://localhost:5173, choose **Play**, pick a mode and a map, and press **Start**. The menu works with the mouse or the arrow keys, Enter and Esc.

## Modes

The menu only shows the maps that suit the chosen mode.

- **Free roam**: fight the guards placed on the map and come back after dying. For maps with guards.
- **Team deathmatch**: you against a squad of bots, one life per round. For the smaller maps.
- **Battleground**: everyone for themselves on a large map. You start with a pistol, find the rest, and stay inside the shrinking safe zone. The last one alive wins.

Maps made in the Studio with a play area of 120 m or more are offered for Battleground, smaller ones for Team deathmatch. `?map=<id>&tdm=<bots>` and `?map=<id>&battleground=<bots>` start a match directly. Add `&weather=night` (or `sunset`, `rain`, `fog`, `rainyNight`, `random`) for other conditions; they are listed in `src/weather/conditions.ts`.

## Playing online

Choose **Play online**, type a name and press **Make a room**. Friends open the room's link, or type its five letters under **Play online**. Whoever made the room is the host: they choose the mode, map, weather and number of bots, and press **Start**.

- **Team deathmatch**: pick the blue or the red team; bots fill the empty places. Those who die watch until the next round.
- **Battleground**: play together as one squad, or each alone, against each other and the bots. Things on the ground, cars and the safe zone are the same for everyone.

Up to 10 people fit in a room. Hold Tab to see who is playing. When the host leaves, the match ends and the others stay in the room.

`npm run dev` hosts rooms too, but only for this computer. For others, build the game and run its server:

```
npm run build
npm start
```

This serves the game and its rooms on port 8080 (set `PORT` for another). People on the same network open `http://<this computer's address>:8080`. To play over the internet, run the same two commands on a public server with WebSocket support and HTTPS. Never put `npm run dev` on the internet: the Map Studio in it can write files.

How it works: the server only passes messages between the people in a room. The host's computer runs the bots, everyone's health, the rules and the cars nobody drives. Each player moves their own soldier and decides what their bullets hit, so aiming doesn't feel delayed, but someone who changes the game on their own computer could cheat. Play with people you trust.

## Controls

| Key   | Action                  |
|-------|-------------------------|
| WASD  | Move                    |
| Shift | Sprint                  |
| Space | Jump (hold for full height); climb up while hanging |
| W at a wall, in the air | Grab the edge and climb; let go of W to stay hanging |
| A / D while hanging | Move along the edge |
| S / Ctrl while hanging | Drop |
| Ctrl / C | Crouch              |
| R     | Reload                  |
| 1/2/3 | Equip AK / pistol / knife |
| Tab   | Hold to see the whole map, and the players online |
| F     | Pick up (Battleground), get into or out of a car |
| W A S D / Space in a car | Drive / handbrake |
| H     | Use a med kit (Battleground) |
| T     | Torch or headlights, at night |
| LMB   | Fire                    |
| **RMB** | **Aim Down Sights (ADS)** |
| **V** | **Toggle FPP ↔ TPP**     |
| Esc / M | Pause: resume, restart, settings, quit to menu |

**Debug controls** (when `?debug` is in the URL or `localStorage.debug` is set):

| Key   | Action                  |
|-------|-------------------------|
| F7    | Toggle player debugger  |

## Architecture

```
src/
├── main.ts                 Bootstrap, fixed-step physics loop, view toggle wiring
├── Renderer.ts             WebGLRenderer + HUD canvas overlay
├── Scene.ts                Lights, sky, GLB map → trimesh colliders, lazy map loader
├── PhysicsSystem.ts        Rapier 3D world, raycast, spherecast
├── InputManager.ts         Pointer Lock + edge-triggered keys
├── Camera.ts               FPP/TPP rig; spherecast back-off for TPP camera
├── Player.ts               Quake-style PM_Accelerate on a dynamic capsule
├── MapMenu.ts              Main menu: mode, map, soldiers, settings
├── HUD.ts                  In-game overlay: health, ammo, score, kill feed, death screen
├── settings.ts             Volume, sensitivity and other saved preferences
├── ui/ui.css               Styling of the menus and loading screen
├── menu/
│   ├── dom.ts                 Menu entries, sliders and keyboard navigation
│   ├── panels.ts              Settings and controls, shared by both menus
│   ├── PauseMenu.ts           Shown when Esc releases the mouse
│   ├── OnlineLobby.ts         Making and joining rooms
│   └── CharacterPreview.ts    The 3D soldier in the main menu
├── weapon/
│   ├── WeaponData.ts          AK / pistol / knife stats + size and grip in the hand
│   ├── weaponModel.ts         Loads, normalizes and mounts models (player + enemies)
│   ├── WeaponLogicSystem.ts   Idle / Firing / Reloading / Switching FSM
│   ├── WeaponRenderer.ts      Shows the held weapon; muzzle / eject positions
│   └── WeaponShooter.ts       Raycast + impact / decal / shell / muzzle FX
├── particle/
│   ├── GLSLParticleSystem.ts        Custom shader Points; muzzle / smoke
│   ├── BulletInstancedParticleSystem.ts InstancedMesh brass shells
│   ├── DecalSystem.ts               Bullet-hole decals (FIFO, fade)
│   └── ImpactParticle.ts            Debris cone along surface normal
├── character/
│   ├── ThirdPersonCharacter.ts   Loads Mixamo Y Bot + anims; spine aim
│   ├── CharacterAnimator.ts      Normalized clip blending, stride and jump syncing
│   ├── UpperBodyLayer.ts         Weapon poses on the arms while the legs move
│   ├── groundMove.ts             Picks the walk / run / strafe clip (player + enemies)
│   ├── SpineAim.ts               Aims the upper body (player + enemies)
│   ├── locomotionBindings.ts     Map Mixamo animation names to in-engine states
│   ├── locomotionConstants.ts    Movement constants, speeds, accelerations
│   ├── rigHelpers.ts             Bone lookup, transform helpers
│   ├── characterAssets.ts        Asset paths and metadata
│   └── ThirdPersonCharacter.ts   Main controller
├── audio/
│   ├── AudioManager.ts       Plays sounds with distance, panning and travel time
│   ├── soundBank.ts          Every sound and how loud it is
│   ├── synth.ts              Generates the interface and round sounds
│   ├── Surroundings.ts       Picks the background sound from what stands nearby
│   ├── surfaces.ts           What the ground and props are made of, for steps and hits
│   └── StepTracker.ts        Times footsteps to the movement speed
├── ai/
│   ├── Enemy.ts              Patrol, search and combat; sight, movement, shooting
│   ├── EnemySquad.ts         Runs a session's enemies and passes alerts between them
│   ├── enemyConstants.ts     Enemy tuning: senses, speeds, accuracy
│   ├── CharacterPool.ts      Object pool for enemy instances
│   ├── DamageSystem.ts       Damage callbacks, health tracking
│   └── NavGrid.ts            Pathfinding grid for waypoint navigation
├── net/
│   ├── room.ts               What players and the server send each other about rooms
│   ├── messages.ts           What players send each other during a match
│   ├── RoomClient.ts         The connection to the room server
│   ├── OnlineMatch.ts        A match with people on other computers
│   ├── hostRules.ts          Rounds, spawns and winners, run by the host
│   ├── RemotePlayer.ts       A soldier moved by someone else
│   ├── Timeline.ts           Smooths what arrives over the network
│   ├── lerpVehicle.ts        The same for cars
│   └── backgroundTimer.ts    Keeps the match going while the page is hidden
├── maps/
│   ├── index.ts              Metadata registry + lazy loader (loadMap function)
│   ├── shootRange.ts         Kenney prop-based map
│   ├── suburbanStreet.ts     Kenney prop-based map
│   ├── industrialYard.ts     Kenney prop-based map
│   ├── mapScenes.ts          Ground or GLB of each map (game + Studio)
│   ├── propTraits.ts         Which props are solid
│   ├── PropBatcher.ts        Draws the props of an area together
│   ├── ColliderBatcher.ts    Joins the solid shapes of an area together
│   ├── deathmatch1.ts        Pre-authored TDM arena
│   └── deathmatch2.ts        Pre-authored TDM arena
├── modes/
│   ├── session.ts            What every mode has in common
│   ├── TdmMatch.ts           Team deathmatch
│   ├── BattlegroundMatch.ts  Last one alive on a large map
│   ├── battlegroundBots.ts   Where its bots start and go
│   ├── Backpack.ts           Med kits and ammo picked up
│   ├── SafeZone.ts           The shrinking circle and its wall
│   └── Loot.ts               Things to find on the ground
├── vehicle/
│   ├── Vehicle.ts            One car: wheels, engine, damage
│   └── Garage.ts             Parks the cars; getting in and out, crashes, explosions
├── weather/
│   ├── conditions.ts         Every time of day and weather, with its colours
│   ├── Weather.ts            Applies them; torch and headlights
│   └── Rain.ts               Falling drops around the camera
├── ui/
│   └── Minimap.ts            Round map with compass, and the whole map on Tab
├── common/
│   └── math.ts               Utility math functions (clamp, lerp, etc.)
├── debug/
│   ├── log.ts                Debug logging with toggles
│   ├── PlayerDebugger.ts     Visual debugging for player physics
│   └── WeaponTransformDebugger.ts Bone and weapon position visualization
├── setup/
│   ├── mapFlow.ts            Map selection and loading flow
│   ├── mapPicture.ts         Draws a map from above for the minimap
│   ├── matchController.ts    Match lifecycle and state management
│   ├── hudState.ts           HUD text and state updates
│   ├── particles.ts          Particle system initialization
│   ├── spriteFx.ts           Sprite FX system setup
│   ├── weaponHitHandlers.ts  Weapon impact handlers (decals, damage)
│   ├── enemyCombat.ts        Sounds and effects of enemy actions
│   ├── enemyLifecycle.ts     Enemy spawning and cleanup
│   ├── audio.ts              Player footsteps, landing, heartbeat, countdown
│   ├── onlineEffects.ts      Shots and steps of people on other computers
│   ├── muzzleFx.ts           Muzzle flash FX setup
│   └── devBots.ts            Dev mode bot spawning
```

**Key architectural changes:**

- **Maps** (`src/maps/index.ts`): Now uses a lazy-loader pattern. `MapMeta` (id, name, description) is metadata-only; `loadMap(id)` dynamically imports the full `MapDefinition` on demand.
- **Scene.ts**: Now calls `loadMap()` instead of eagerly importing all maps.
- **MapMenu.ts**: Shows only metadata from the registry; actual map code loads when selected.
- **Setup folder**: Initialization code for various systems (match flow, HUD, particles, enemies, audio).
- **AI folder**: Enemy spawning, character pooling, damage tracking, navigation.
- **Debug folder**: Optional visualization tools for development.


## Feature workflow

```mermaid
graph TD
    Input["InputManager<br/>WASD, Mouse, Keys"]
    Player["Player<br/>Movement + Crouch"]
    Physics["PhysicsSystem<br/>Raycast, Capsule"]
    Camera["Camera<br/>FPP/TPP Toggle"]
    
    Weapon["WeaponLogicSystem<br/>FSM: Idle/Fire/Reload"]
    Shooter["WeaponShooter<br/>Raycast Hit"]
    
    Damage["DamageSystem<br/>Health Tracking"]
    Enemy["Enemy AI<br/>Pathfind + Combat"]
    
    Particles["Particles<br/>Muzzle/Decals/Shell"]
    Audio["AudioManager<br/>Spatial Audio"]
    
    HUD["HUD<br/>Crosshair/Ammo/FPS"]
    
    Input --> Player
    Input --> Weapon
    Player --> Physics
    Physics --> Camera
    Physics --> Player
    
    Input --> Camera
    Camera --> Weapon
    Weapon --> Shooter
    Shooter --> Damage
    Shooter --> Particles
    Shooter --> Audio
    
    Damage --> Enemy
    Enemy --> Physics
    
    Weapon --> HUD
    Player --> HUD
    Enemy --> HUD
```

## Map Studio

The level editor for spawns, patrol routes and props. Start it with `npm run studio`, or open **http://localhost:5173/studio** while `npm run dev` is running. The code is in `src/studio/`; how to use it is in [studio/README.md](studio/README.md).

**Save** writes `public/assets/maps/<mapId>.layout.json`, which the game loads. Until then your work is a draft in the browser, and only the Studio's **Play** button uses it.

An AI can build maps too: `npm run map -- guide` explains how, and the Studio has an **AI** button for chat AIs.

The three Kenney maps are generated by `npm run layouts`, which uses the real model sizes and fails if props overlap. Running it overwrites what you saved for those maps, including their ramps, platforms and hills.

## How FPP and TPP stay in sync

Both views show the same character with the same weapon in its right hand. First
person places the camera at the head bone and hides the head; third person moves
the camera behind the shoulder.

The crosshair raycast always uses `camera.three.position` and the camera-forward
direction, so shooting behavior is identical in both views — only what you *see*
changes. In TPP, `applySpineAim(pitch)` adds an additive rotation to the
`mixamorigSpine1` / `mixamorigSpine2` bones so the upper body actually points at
where the crosshair is.

## Asset setup (you provide)

The game runs out of the box with primitive placeholders. Drop these in to upgrade:

### Map

```
public/assets/maps/dust.glb         (Y-up, 1 unit = 1 m, every mesh → trimesh collider)
```

### Mixamo character

1. Go to **[mixamo.com](https://www.mixamo.com)** → sign in (free Adobe account)
2. Pick **"Y Bot"** and download:
   - Format: **glTF Binary (.glb)** (or FBX → convert with `fbx2gltf`)
   - Skin: **WITH SKIN**
   - Save as `public/assets/character/ybot.glb`
3. For each animation below, search Mixamo, click Download:
   - Format: **glTF Binary (.glb)**
   - Skin: **WITHOUT SKIN** ← reuses Y Bot's skeleton, no retargeting needed
   - FPS: 30, Keyframe Reduction: none
4. Save under `public/assets/character/animations/`:

| File                  | Mixamo search term       |
|-----------------------|--------------------------|
| `idle.glb`            | Idle                     |
| `walk_forward.glb`    | Walking                  |
| `run_forward.glb`     | Running                  |
| `strafe_left.glb`     | Left Strafe Walking      |
| `strafe_right.glb`    | Right Strafe Walking     |
| `walk_backward.glb`   | Walking Backwards        |
| `jump.glb`            | Jumping                  |
| `firing_rifle.glb`    | Firing Rifle             |
| `reload_rifle.glb`    | Reload Rifle             |

5. Rename `public/assets/character/manifest.json.example` → `manifest.json`.

The runtime fetches `manifest.json`; if it's missing, you get the placeholder
humanoid. Adding more animations is data-only — extend the manifest and the
bindings in `ThirdPersonCharacter.load()`.

## Maps

Drop GLBs into `public/assets/maps/` or add new map modules under `src/maps/`. Maps are **lazy-loaded** — only metadata is in the initial bundle:

1. **Metadata-only import** in `MapMenu.ts`:
   ```typescript
   import { MAPS } from './maps'  // Only id, name, description
   ```

2. **Dynamic import** in `Scene.ts` when a map is selected:
   ```typescript
   const mod = await loadMap(id)  // Full map module loaded on-demand
   ```

### Adding a new map

1. Create `src/maps/myMap.ts`:
   ```typescript
   import type { MapDefinition } from './index'
   
   export const myMap: MapDefinition = {
     id: 'myMap',
     name: 'My Map',
     description: 'Description here',
     scene: { groundSize: 220, groundColor: 0x6d7c62 },
     async build(b) {
       // Place props and set up the map
       await b.place('./assets/kenney/roads/tile-low.glb', [0, 0, 0], 0, 1)
     }
   }
   ```

2. Add to the loader switch in `src/maps/index.ts`:
   ```typescript
   export async function loadMap(id: string): Promise<MapDefinition | null> {
     switch (id) {
       case 'myMap':
         return (await import('./myMap')).myMap
       // ...
     }
   }
   ```

3. Add metadata to `MAPS` array in `src/maps/index.ts`:
   ```typescript
   export const MAPS: MapMeta[] = [
     { id: 'myMap', name: 'My Map', description: 'Description here' },
     // ...
   ]
   ```

Each map becomes a separate JS chunk (typically 0.2–3 KB gzipped) and only loads when selected.

## Weapons

Drop GLBs into `public/assets/weapons/ak47.glb` etc. If absent, a chunky
primitive rifle is rendered. Each weapon's `mount` in `src/weapon/WeaponData.ts`
sets its real length in metres and where the hand grips it, so it is the same
size on every character. Add `?debug` to the URL to tune it live.

## Inspecting a GLB

```
npx tsx scripts/inspect-glb.ts public/assets/character/ybot.glb
```

Lists animation clips, bone node names, and skins — useful to confirm the
exact Mixamo bone names you got and adjust `WeaponData.ts` offsets.

## Build configuration

The `vite.config.ts` includes optimizations for production builds:

```typescript
build: {
  target: 'es2022',
  sourcemap: false,
  chunkSizeWarningLimit: 2100,  // Accommodate Rapier (2,055 KB)
  rollupOptions: {
    output: {
      manualChunks(id) {
        // Split Three.js and Rapier into separate chunks
        if (id.includes('three')) return 'three'
        if (id.includes('@dimforge/rapier3d-compat')) return 'rapier'
      },
      codeSplitting: true  // Enable explicit code-splitting
    }
  }
}
```

Maps are dynamically imported and automatically split into separate chunks by Rollup.

## Rapier WASM note

This template uses **`@dimforge/rapier3d-compat`**, which inlines the WASM as
base64 (≈ 760 KB gzipped). No extra Vite plugins. If you switch to the
non-`-compat` `@dimforge/rapier3d`, you'll need `vite-plugin-wasm` +
`vite-plugin-top-level-await`.

## Bundle size & optimization

Latest production build (with lazy-loaded maps):

```
Initial load:
  dist/assets/index-*.js       ~31 KB gz   (app + menu code)
  dist/assets/three-*.js      ~150 KB gz   (Three.js + GLTFLoader)
  dist/assets/rapier-*.js     ~772 KB gz   (Rapier WASM, base64-embedded)
                              ───────────
                              ~953 KB gz first load

Lazy-loaded on map selection:
  dist/assets/shootRange-*.js        ~1 KB gz
  dist/assets/suburbanStreet-*.js    ~1 KB gz
  dist/assets/industrialYard-*.js    ~1 KB gz
  dist/assets/deathmatch1-*.js     ~0.2 KB gz
  dist/assets/deathmatch2-*.js     ~0.2 KB gz
```

### Optimization details

- **Maps are lazy-loaded**: Only metadata (id, name, description) is in the initial bundle. The actual map code loads when the user selects a map from the menu.
- **Code-splitting enabled**: Vite automatically splits large dependencies (Three.js, Rapier) into separate chunks.
- **Dynamic imports**: Map modules use dynamic `import()`, keeping them out of the initial bundle.
- **GLB assets**: Character, weapons, and map GLB files are fetched on-demand and don't count against the bundle.

## Credits

Sounds and models by other people are listed in [CREDITS.md](CREDITS.md), with their sources.

## License

MIT — go nuts.
