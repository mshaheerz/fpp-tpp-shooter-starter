import { Renderer } from './Renderer'
import { Scene } from './Scene'
import { PhysicsSystem } from './PhysicsSystem'
import { InputManager } from './InputManager'
import { CameraRig } from './Camera'
import { Player } from './Player'
import { FALL_OUT_Y } from './player/movementConstants'
import { ThirdPersonCharacter } from './character/ThirdPersonCharacter'
import { WeaponRenderer } from './weapon/WeaponRenderer'
import { FirstPersonGun } from './weapon/FirstPersonGun'
import { ScopeRaise } from './weapon/ScopeRaise'
import { RUN_SPEED_THRESHOLD } from './character/locomotionConstants'
import { pickedGuns } from './weapon/loadout'
import { TANK_GUN, WEAPONS, type WeaponId } from './weapon/WeaponData'
import { MeleeAttack } from './weapon/MeleeAttack'
import { Rockets, SHELL_SPEED } from './weapon/Rockets'
import { Throwing } from './weapon/Throwing'
import { Thrown, ThrowPath } from './weapon/Thrown'
import { WeaponShooter } from './weapon/WeaponShooter'
import { WeaponLogicSystem } from './weapon/WeaponLogicSystem'
import { HUD } from './HUD'
import { LOADING_PLANS, LoadingScreen, type LoadingStep } from './ui/LoadingScreen'
import { Vector3, type Object3D } from 'three'
import { WeaponTransformDebugger } from './debug/WeaponTransformDebugger'
import PlayerDebugger from './debug/PlayerDebugger'
import { MapMenu, type MenuSelection } from './MapMenu'
import { DamageSystem, ZONE_TEAM, type Combatant } from './ai/DamageSystem'
import { CharacterPool } from './ai/CharacterPool'
import { hideFromBots } from './ai/Enemy'
import { EnemyGlow } from './character/EnemyGlow'
import { preloadEnemyWeapon } from './ai/EnemyWeapon'
import { NavGrid } from './ai/NavGrid'
import {
  getCharacterDefinitionForSelection,
  loadStoredCharacterSelection,
  normalizeCharacterSelection,
  type CharacterSelection,
} from './character/characterRegistry'
import { dlog, isDebug } from './debug/log'
import { createParticles } from './setup/particles'
import { createSpriteFx } from './setup/spriteFx'
import AudioManager from './audio/AudioManager'
import { playAreaOf } from './maps/mapScenes'
import { vehicleStands } from './maps/raceTrack'
import { clamp } from './common/math'
import { Spectator } from './modes/Spectator'
import { BagScreen } from './menu/BagScreen'
import { GunScreen } from './menu/GunScreen'
import { PauseMenu } from './menu/PauseMenu'
import { createCountdownSound, createPlayerSounds } from './setup/audio'
import { createExplosions } from './setup/explosions'
import { SoftThings } from './soft/SoftThings'
import { createWeaponHitHandlers } from './setup/weaponHitHandlers'
import { createEnemyEvents } from './setup/enemyCombat'
import { createMatchController } from './setup/matchController'
import { createRoamSession } from './setup/roamSession'
import { countDownloads, measureDownloads } from './setup/downloads'
import { createMapLoader, describeMatch, getRequestedSession, pickInitialMap } from './setup/mapFlow'
import { setUpPhoneScreen } from './ui/phoneScreen'
import { drawHudFrame } from './setup/hudState'
import { drawItemPictures } from './setup/itemPictures'
import { useLightPictures } from './setup/lightPictures'
import { drawMapPicture } from './setup/mapPicture'
import { onLayoutChange } from './touch/LayoutEditor'
import { setUpGyro } from './touch/gyro'
import { TouchControls } from './touch/TouchControls'
import { isTouch } from './common/device'
import { preloadDuringMenu } from './setup/preload'
import { prepareShaders, uploadTextures } from './setup/prepareShaders'
import type { DebugMenu } from './debug/DebugMenu'
import { loadLayout } from './maps/layoutLoader'
import { findPlayerSpawn } from './maps/playerSpawn'
import type { MapLayout } from './maps/layoutTypes'
import { createOnlineEffects, showHit } from './setup/onlineEffects'
import { HAS_ONLINE } from './net/hasOnline'
import { OnlineMatch } from './net/OnlineMatch'
import { RoomClient } from './net/RoomClient'
import { createBackgroundTimer } from './net/backgroundTimer'
import type { SessionConfig } from './modes/session'
import { Training } from './modes/Training'
import { Garage } from './vehicle/Garage'
import type { Vehicle } from './vehicle/Vehicle'
import { DEFAULT_CONDITIONS, pickConditions } from './weather/conditions'
import { Weather } from './weather/Weather'

const FIXED_DT = 1 / 60
/** How far (m) a bullet that missed the player still moves cloth. */
const ENEMY_MISS_LENGTH = 60
const STORM_WIND = 1.6
const _eyeTmp = new Vector3()
const _forwardTmp = new Vector3()
const _fallenTmp = new Vector3()
const _hitTmp = new Vector3()

async function main() {
  setUpPhoneScreen()
  useLightPictures()
  countDownloads()
  const loading = new LoadingScreen()
  loading.begin(LOADING_PLANS.page)
  loading.enter('engine')
  const physics = await PhysicsSystem.init()
  const renderer = new Renderer()
  const scene = new Scene(renderer.gl)
  const cam = new CameraRig()
  const input = new InputManager(renderer.domElement)
  setUpGyro(input)
  const audio = new AudioManager()

  renderer.attachCamera(cam.three)
  window.addEventListener('resize', () => {
    cam.three.aspect = window.innerWidth / window.innerHeight
    cam.three.updateProjectionMatrix()
  })

  loading.enter('menu')
  await loading.painted()
  const connection = new RoomClient()
  const mapMenu = new MapMenu(audio, connection)
  preloadDuringMenu(mapMenu, scene)
  let currentMapId = 'shootRange'
  const loadMap = createMapLoader(scene, physics, loading, (id) => {
    currentMapId = id
  })

  const params = new URLSearchParams(location.search)

  /** Show the loading screen for a match. */
  function beginLoading(plan: readonly LoadingStep[], mapId: string, session: SessionConfig) {
    const room = session.mode === 'online' ? connection.room?.settings : undefined
    const mode = session.mode === 'online' ? room?.mode ?? 'tdm' : session.mode
    loading.begin(plan, describeMatch(mapId, mode, (room ?? session).conditions))
  }

  // Check if launched from Studio (query params)
  const launchMap = params.get('map')
  let initialSelection: Awaited<ReturnType<typeof pickInitialMap>>

  if (launchMap) {
    // Skip menu — launched from Studio's Run button
    const session = getRequestedSession(params)
    beginLoading(LOADING_PLANS.firstMatch, launchMap, session)
    await loadMap(launchMap)
    initialSelection = {
      currentMapId: launchMap,
      session,
      characterSelection: loadStoredCharacterSelection(),
    }
  } else {
    loading.finish()
    initialSelection = await pickInitialMap(mapMenu, loadMap, ({ mapId, session }) => {
      void input.capture()
      beginLoading(LOADING_PLANS.firstMatch, mapId, session)
    }, HAS_ONLINE ? params.get('join') : null)
  }

  let selectedCharacters = initialSelection.characterSelection

  const player = new Player(physics)
  scene.add(player.debugMesh)
  player.debugMesh.visible = false

  const damage = new DamageSystem()
  damage.register(player)
  damage.registerCollider(player.colliderHandle, player)
  damage.registerCollider(player.lyingHandle, player)

  if (import.meta.env.DEV && isDebug()) new PlayerDebugger(player)

  const character = new ThirdPersonCharacter(physics)
  scene.add(character.object)
  const enemyPool = new CharacterPool()
  let activePlayerCharacterId: string | null = null
  let activeEnemyCharacterId: string | null = null
  let rebindCurrentWeapon: (() => Promise<void>) | null = null
  let syncCharacterView: (() => void) | null = null

  async function applyCharacterSelection(nextSelection: CharacterSelection) {
    const normalized = normalizeCharacterSelection(nextSelection)
    selectedCharacters = normalized

    const playerDefinition = getCharacterDefinitionForSelection(normalized, 'player')
    const enemyDefinition = getCharacterDefinitionForSelection(normalized, 'enemy')
    const needsPlayerReload = activePlayerCharacterId !== playerDefinition.id
    const needsEnemyReload = activeEnemyCharacterId !== enemyDefinition.id
    if (!needsPlayerReload && !needsEnemyReload) return

    loading.enter('soldiers', measureDownloads())
    if (needsPlayerReload) {
      try {
        await character.load(playerDefinition)
        activePlayerCharacterId = playerDefinition.id
        dlog('[character] loaded player character', playerDefinition.id)
      } catch (error) {
        console.warn('[character] using placeholder humanoid for player', playerDefinition.id, error)
      }
    }

    if (needsEnemyReload) {
      await enemyPool.init(enemyDefinition)
      activeEnemyCharacterId = enemyDefinition.id
      dlog('[character] loaded enemy character', enemyDefinition.id)
    }

    if (rebindCurrentWeapon) await rebindCurrentWeapon()
    syncCharacterView?.()
  }

  await applyCharacterSelection(selectedCharacters)
  await preloadEnemyWeapon()

  const soft = new SoftThings(physics, scene)

  let layout: MapLayout | null = null
  let nav!: NavGrid
  let navDebug: Object3D | null = null

  /** Read the current map's layout and work out where characters can walk. */
  async function prepareMap() {
    layout = await loadLayout(currentMapId)
    await soft.setMap(layout?.soft)
    // Rapier's queries only see newly added colliders after a step, and enemy
    // spawning relies on them to check that a spot is free.
    physics.step(0)
    nav = new NavGrid(physics, { halfExtent: playAreaOf(currentMapId), cell: 0.9 })
    const { x = 0, y = 0, z = 0 } = layout?.playerSpawn ?? {}
    nav.keepReachableFrom(new Vector3(x, y + 1, z))

    if (navDebug) scene.remove(navDebug)
    navDebug = params.has('nav') ? nav.buildDebugObject() : null
    if (navDebug) scene.add(navDebug)
  }
  await prepareMap()

  loading.enter('weapons', measureDownloads())
  await loading.painted()
  const weapons = new WeaponRenderer()
  await weapons.preload()
  if (import.meta.env.DEV && isDebug()) new WeaponTransformDebugger(weapons)

  const { smokeSprites, flashSprites } = await createSpriteFx(scene)
  const particles = createParticles(scene)
  const { muzzleFx, hitFx, smoke, decals, shells } = particles
  hideFromBots((from, to) => smoke.blocks(from, to))
  const explosions = createExplosions({ scene, physics, damage, player, cam, audio, soft, onBlast: (center, by) => garage.blast(center, by) })

  const rockets = new Rockets({ scene, physics, smoke: () => smokeSprites, explode: (at, by) => explosions.trigger(at, by) })

  const thrown = new Thrown({
    scene, physics, audio,
    onEnd: (id, at, by) => {
      if (id === 'grenade') {
        explosions.trigger(at, by)
        return
      }
      smoke.start(at)
      audio.play('smoke', { position: at })
    },
  })
  const throwPath = new ThrowPath(physics)
  scene.add(throwPath.object)

  const weaponHitHandlers = createWeaponHitHandlers({
    damage, player, scene, flashSprites, hitFx, audio,
    hitVehicle: (handle, amount) => garage.shoot(handle, amount),
    onBarrelDestroyed: (center) => explosions.trigger(center),
    onGunshot: (direction, length, stats, muzzle) => {
      getSquad().hearGunshot(cam.three.position, direction, length)
      getOnline()?.shot(stats, muzzle, direction, length)
      getTraining()?.countShot()
      soft.shoot(cam.three.position, direction, length)
    },
    onPropHit: (id, amount, point, direction) => {
      getOnline()?.propHit(id, amount, point, direction)
      getTraining()?.hitProp(id, amount, point)
    },
  })
  const shooter = new WeaponShooter(physics, weapons, muzzleFx, decals, shells, weaponHitHandlers.onHit, weaponHitHandlers.onMuzzle,
    (from, direction, muzzle, stats) => {
      audio.play(stats.sound)
      rockets.launch(from, direction, muzzle, player, player.body)
      getSquad().hearGunshot(from, direction, 0)
      getOnline()?.shot(stats, muzzle, direction, 0)
    })

  const melee = new MeleeAttack(physics, (handle) => damage.isCombatant(handle), weaponHitHandlers.onHit)

  let currentWeaponId: WeaponId = 'ak47'
  function updateStance() {
    character.useAnimationSet(WEAPONS[currentWeaponId].stance)
  }
  async function equip(id: WeaponId) {
    currentWeaponId = id
    updateStance()
    await weapons.equip(id, character.rightHand)
  }
  rebindCurrentWeapon = () => equip(currentWeaponId)

  const scopeRaise = new ScopeRaise()
  const firstPersonGun = new FirstPersonGun()
  /** The arms are free to hold the weapon in this frame. */
  let handsFree = false
  let isHeadShown = true
  function showHead(visible: boolean) {
    isHeadShown = visible
    character.setHeadVisible(visible)
  }

  const applyMode = () => {
    showHead(!cam.hidesHead)
    character.weight.enabled = cam.mode === 'TPP'
    updateStance()
  }
  syncCharacterView = applyMode
  cam.onModeChange = applyMode
  await equip('ak47')
  applyMode()

  const logic = new WeaponLogicSystem(input, cam, shooter, melee, character, player.body, equip)
  logic.onSound = (name) => audio.play(name)
  logic.scopes.onChange = (id) => weapons.setScope(id, logic.scopes.on(id))
  weapons.setScope('sniper', logic.scopes.on('sniper'))
  logic.onShot = () => firstPersonGun.shoot(logic.stats.cameraShake * 20)
  logic.onBolt = (time) => weapons.workBolt(time)
  const throwing = new Throwing({
    input, cam, physics, player, logic, path: throwPath,
    getHand: () => character.rightHand,
    onReady: () => audio.play('rustle', { volume: 2 }),
    onPull: () => audio.play('pin'),
    onThrow: (id, from, velocity, left) => {
      audio.play('toss')
      thrown.launch(id, from, velocity, player, player.body, left)
      getOnline()?.threw(id, from, velocity, left)
    },
  })
  const enemyGlow = new EnemyGlow()
  /** Let go of the aim and of a grenade held ready. */
  function dropHeld() {
    logic.dropAim()
    throwing.cancel()
  }
  const hud = new HUD(renderer.hudCtx, renderer.hudCanvas)
  const weather = new Weather(scene, physics, audio)
  // The build leaves this out, whatever the .env file says.
  let debugMenu: DebugMenu | null = null
  if (import.meta.env.DEV && import.meta.env.VITE_DEBUG_MENU === 'true') {
    const { DebugMenu } = await import('./debug/DebugMenu')
    debugMenu = new DebugMenu({ renderer, scene, cam, weather, physics, player, weapons, logic, input, getNav: () => nav })
  }
  async function updateMinimap() {
    let drawn = 0
    loading.enter('overview', () => drawn)
    await loading.painted()
    // Seen in daylight, whatever the weather was.
    weather.set(DEFAULT_CONDITIONS)
    const halfExtent = playAreaOf(currentMapId)
    hud.minimap.setMap(await drawMapPicture(renderer.gl, scene, halfExtent, [character.object, soft.object], (done) => { drawn = done * 0.3 }, () => loading.coast(6)), halfExtent)
  }
  await updateMinimap()
  let packed = 0
  loading.enter('gear', () => packed)
  await hud.prepareScopes((done) => { packed = done / 2 })
  await loading.coast(2)
  const itemPictures = await drawItemPictures(renderer.gl, (done) => { packed = 0.5 + done / 2 })
  const bagScreen = new BagScreen({
    audio, logic, pictures: itemPictures,
    getAccess: () => getMatch()?.bag,
    useMedkit: () => getMatch()?.useMedkit?.(),
    hasPickedGuns,
    onClose: () => closeBag(),
  })
  const gunScreen = new GunScreen({
    audio,
    // Until the round begins, they come right away.
    onPick: () => { if (player.alive && isCountingDown()) logic.resupply(pickedGuns()) },
    onClose: () => closeBag(),
  })

  /** Whether the player brings the guns picked in the menu. Elsewhere the mode decides. */
  function hasPickedGuns(): boolean {
    const { mode } = sessionConfig
    return mode === 'roam' || mode === 'tdm' || (mode === 'online' && connection.room?.settings.mode === 'tdm')
  }

  const tdmPhase = () => {
    const state = getMatch()?.state
    return state?.mode === 'tdm' ? state.phase : null
  }
  const isCountingDown = () => tdmPhase() === 'countdown'

  /** After dying, and between the rounds. */
  function canPickGuns(): boolean {
    if (!hasPickedGuns()) return false
    const phase = tdmPhase()
    if (phase === null || phase === 'active') return !player.alive
    return phase !== 'matchEnd'
  }

  function openBag(screen: BagScreen | GunScreen = bagScreen) {
    // Before the mouse is let go, so that this doesn't pause the game.
    screen.open()
    input.keepsKeys = true
    input.letGo()
  }

  function closeBag(goOn = true) {
    if (!bagScreen.isOpen() && !gunScreen.isOpen()) return
    bagScreen.close()
    gunScreen.close()
    input.keepsKeys = false
    if (goOn) void input.capture()
  }

  function updateBag() {
    const canUse = player.alive && !garage.driving
    if (input.wasPressed('KeyB')) {
      if (bagScreen.isOpen()) closeBag()
      else if (input.engaged && canPickGuns()) openBag(gunScreen)
      else if (input.engaged && canUse) openBag()
    }
    if (bagScreen.isOpen() && !canUse) closeBag()
    if (gunScreen.isOpen()) {
      if (!canPickGuns()) closeBag()
      gunScreen.explain(player.alive && isCountingDown() ? 'You get them right away.' : tdmPhase() ? 'You get them in the next round.' : 'You get them in your next life, which waits until you are done.')
    }
    bagScreen.update()
  }

  function showPlayer(visible: boolean) {
    character.object.visible = visible
    weapons.setVisible(visible)
  }

  /** The cannon of a tank goes off. */
  function launchShell(owner: Combatant, tank: Vehicle, muzzle: Vector3, direction: Vector3) {
    audio.play('sniper', { position: muzzle, volume: 2.2, rate: 0.5 })
    audio.play('explosion', { position: muzzle, volume: 0.6, rate: 1.7 })
    flashSprites?.spawn(muzzle, { count: 4, life: [0.05, 0.12], speed: [1, 7], size: [0.6, 1.1], grow: 1.6, spread: 0.25, dir: direction, opacity: 0.9, gravity: 0, drag: 6 })
    smokeSprites?.spawn(muzzle, { count: 9, life: [0.5, 1.4], speed: [1.5, 8], size: [0.4, 0.8], grow: 2.6, spread: 0.3, dir: direction, opacity: 0.5, gravity: -0.2, drag: 4 })
    rockets.launch(muzzle, direction, muzzle, owner, tank.body, SHELL_SPEED)
  }

  const garage = new Garage({
    physics, scene, player, cam, damage, audio, smoke: smokeSprites,
    explode: (at, by) => explosions.trigger(at, by),
    showPlayer,
    fireShell: (tank, muzzle, direction) => {
      launchShell(player, tank, muzzle, direction)
      cam.shake(0.22)
      getSquad().hearGunshot(muzzle, direction, 0)
      getOnline()?.shell(tank, muzzle, direction)
    },
    fireGun: (muzzle, direction, body) => shooter.fireFrom(muzzle, direction, muzzle, TANK_GUN, body),
  })

  const spectator = new Spectator({
    player, cam, input, garage,
    // Nobody needs to watch the dummies of the training ground.
    getOthers: () => getTraining() ? [] : getOnline()?.others ?? getSquad().members,
    // In the other modes the player is back within seconds.
    isAutomatic: () => sessionConfig.mode === 'online' || sessionConfig.mode === 'battleground',
  })
  const getViewpoint = () => spectator.viewpoint

  // ── Session: one match, or free roam ──────────────────────────────────────

  let kills = 0
  let death: { cause: string; time: number } | null = null
  let deathCause = ''
  let sessionConfig: SessionConfig = initialSelection.session
  /** Nothing is drawn meanwhile, and offline the game stands still. */
  let isPreparing = false
  /** Increases with every session, so an old one can't end the loading of a newer one. */
  let preparation = 0

  const enemyEvents = createEnemyEvents({
    audio, scene, muzzleFx, getFlashSprites: () => flashSprites, getEarPosition: () => cam.three.position,
  })
  const { onFire } = enemyEvents
  enemyEvents.onFire = (muzzle, dir, hit, target, shooter) => {
    onFire(muzzle, dir, hit, target, shooter)
    const length = hit ? muzzle.distanceTo(target.position) : physics.raycastMap(muzzle, dir, ENEMY_MISS_LENGTH)?.toi ?? ENEMY_MISS_LENGTH
    soft.shoot(muzzle, dir, length)
    // On the player it would be in front of the eye.
    if (length < ENEMY_MISS_LENGTH && !(hit && target === player)) showHit({ physics, scene, hitFx }, _hitTmp.copy(muzzle).addScaledVector(dir, length), dir)
    if (shooter.team !== player.team) hud.minimap.noteShot(shooter.id, shooter.position)
  }
  const onPickUp = () => audio.play('rustle', { volume: 2 })
  const onPhaseChange = (hasBegun: boolean, playerWon: boolean) => {
    if (hasBegun) audio.play('roundStart')
    else audio.play(playerWon ? 'roundWon' : 'roundLost')
  }
  const getPlayerSpawn = () => findPlayerSpawn(nav, layout)
  const roam = createRoamSession({ physics, scene, player, enemyPool, damage, params, enemyEvents, getViewpoint })
  const { startMatch, adoptMatch, endMatch, getMatch } = createMatchController({
    physics, scene, player, enemyPool, damage, enemyEvents, logic, getViewpoint,
    getCar: () => garage.driving?.position ?? null,
    getNav: () => nav, getLayout: () => layout, getPlayArea: () => playAreaOf(currentMapId), getPlayerSpawn,
    onPickUp,
    onPhaseChange,
    onMatchOver: () => openMenu(),
  })
  const getOnline = () => {
    const match = getMatch()
    return match instanceof OnlineMatch ? match : null
  }
  const getTraining = () => {
    const match = getMatch()
    return match instanceof Training ? match : null
  }
  const getSquad = () => getMatch()?.squad ?? roam.squad

  damage.onDamage = (event) => {
    const { target, source, fromTeam, killed, headshot = false, byVehicle } = event
    if (source === player) {
      getTraining()?.hitDummy(event)
      hud.flashHitMarker(killed, headshot)
      audio.play(headshot ? 'headshot' : 'hitMarker')
      if (killed) audio.play('kill')
      if (killed) kills++
    }
    if (killed) {
      spectator.noteKill(target, source)
      const byZone = fromTeam === ZONE_TEAM
      hud.addKill({
        killer: source?.name ?? (byZone ? 'The zone' : 'Explosion'),
        victim: target.name,
        verb: byVehicle ? 'ran over' : headshot ? 'headshot' : source ? 'shot' : byZone ? 'caught' : 'killed',
        byPlayer: source === player,
        ofPlayer: target === player,
      })
    }
  }
  player.onDamaged = (_amount, source, fromTeam) => {
    audio.play('bodyHit')
    if (!source) {
      hud.flashDamage()
      deathCause = fromTeam === ZONE_TEAM ? 'Caught outside the safe zone' : 'Caught in an explosion'
      return
    }
    const { x, z } = source.getPosition(_eyeTmp).sub(player.position)
    hud.flashDamage(source.id, source.position)
    deathCause = `Shot by ${source.name} from ${Math.max(1, Math.round(Math.hypot(x, z)))} m`
  }
  player.onDeath = (blow) => {
    garage.leave()
    dropHeld()
    weapons.setVisible(true)
    // It may have been hidden by a scope.
    character.object.visible = true
    death = { cause: deathCause, time: 0 }
    audio.play('playerDeath')
    audio.play('collapse')
    showHead(true)
    character.die(player.position, player.capsuleBottomOffset, { velocity: player.velocity, blow, held: weapons.getCurrentObject() })
    cam.startDeathView()
  }
  player.onRespawn = () => {
    death = null
    logic.resupply(hasPickedGuns() ? pickedGuns() : undefined)
    showPlayer(true)
    character.revive()
    cam.endDeathView()
    applyMode()
    spectator.reset()
  }

  const onlineEffects = createOnlineEffects({
    audio, scene, physics, muzzleFx, hitFx, getFlashSprites: () => flashSprites, getEarPosition: () => cam.three.position,
  })

  /** Join the others in the room on the current map. */
  async function startOnline() {
    isPreparing = true
    loading.enter('host')
    const online = new OnlineMatch({
      connection, physics, scene, pool: enemyPool, player, damage, logic, cam, spectator, garage, explosions, enemyEvents, nav, layout,
      playArea: playAreaOf(currentMapId), playerSpawn: getPlayerSpawn(),
      setConditions: (conditions) => weather.set(conditions),
      onStep: onlineEffects.step,
      onShot: (shooter, weapon, muzzle, direction, length) => {
        if (weapon.isLauncher) {
          audio.play(weapon.sound, { position: muzzle })
          rockets.launch(muzzle, direction, shooter.muzzle(new Vector3()), shooter, shooter.body)
          return
        }
        onlineEffects.shot(shooter, weapon, muzzle, direction, length)
        soft.shoot(muzzle, direction, length)
        if (shooter.team !== player.team) hud.minimap.noteShot(shooter.id, shooter.position)
      },
      onShell: (shooter, tank, muzzle, direction) => {
        tank.turret?.recoil()
        launchShell(shooter, tank, muzzle, direction)
      },
      onThrow: (thrower, id, from, velocity, left) => {
        audio.play('toss', { position: from })
        thrown.launch(id, from, velocity, thrower, thrower.body, left)
      },
      isTorchOn: () => weather.current.isDark && weather.isTorchOn && player.alive,
      onPhaseChange,
      onPickUp,
      sitOut: () => {
        garage.leave()
        player.alive = false
        showPlayer(false)
        cam.startDeathView()
        spectator.skipWait()
      },
    })
    adoptMatch(online)
    await online.begin()
    // The match may have ended meanwhile.
    if (getMatch() === online) await prepareToDraw()
  }

  /** Get everything in the scene ready to be drawn, behind the loading screen. */
  async function prepareToDraw() {
    const turn = ++preparation
    isPreparing = true
    const isCurrent = () => turn === preparation
    let done = 0
    const report = (part: number) => { done = part }
    const enter = (step: LoadingStep) => {
      done = 0
      loading.enter(step, () => done)
    }
    // Restarting a match has nothing to prepare, so don't flash the loading screen.
    const notice = window.setTimeout(() => {
      if (!isCurrent() || loading.isOpen) return
      beginLoading(LOADING_PLANS.restart, currentMapId, sessionConfig)
      loading.enter('light', () => done)
    }, 80)
    try {
      enter('light')
      await scene.skyReady
      scene.add(scopeRaise.mark)
      showGlow()
      if (isCurrent()) await prepareShaders(renderer.gl, scene.three, cam.three, report)
      if (isCurrent()) {
        enter('textures')
        await uploadTextures(renderer.gl, scene.three, report)
      }
      // The first picture still takes longer than others; have it done while nobody is looking.
      if (isCurrent()) {
        enter('picture')
        await loading.coast(3)
        if (isCurrent()) renderer.render(scene.three, cam.three)
      }
    } catch (error) {
      console.warn('[loading] could not prepare everything', error)
    }
    scopeRaise.mark.removeFromParent()
    clearTimeout(notice)
    if (!isCurrent()) return
    isPreparing = false
    loading.finish()
  }

  /** Start a match or free roam on the current map. */
  function startSession(config: SessionConfig) {
    endSession()
    sessionConfig = config
    kills = 0
    hud.reset()
    if (config.mode === 'online') {
      // Over before this computer had loaded the map.
      if (connection.room?.playing) void startOnline()
      else openMenu(connection.room ? 'room' : 'online')
      return
    }
    weather.set(pickConditions(config.conditions))
    debugMenu?.begin()
    if (config.mode !== 'roam') startMatch(config)
    else roam.start(nav, layout, getPlayerSpawn())
    if (layout?.raceTrack) garage.parkAt(vehicleStands(layout.raceTrack))
    else garage.fill(nav, layout, playAreaOf(currentMapId), player.position)
    void prepareToDraw()
  }

  function endSession() {
    spectator.reset()
    closeBag(false)
    weather.silence()
    garage.clear()
    endMatch()
    roam.squad.clear()
    explosions.clear()
    rockets.clear()
    thrown.clear()
    smoke.clear()
    dropHeld()
    enemyGlow.update([], innerHeight)
    character.endFall()
    soft.reset()
  }

  // ── Menus ─────────────────────────────────────────────────────────────────

  const startPrompt = document.getElementById('start-prompt')!
  const pauseMenu = new PauseMenu(audio, {
    resume: () => void input.capture(),
    restart: () => {
      startSession(sessionConfig)
      void input.capture()
    },
    quit: () => {
      if (getOnline()) connection.leave()
      openMenu()
    },
  })
  input.onLockChange = (locked) => {
    if (!locked) dropHeld()
    if (locked) {
      closeBag(false)
      pauseMenu.close()
    }
    // The debug panels need the mouse while the game keeps running.
    else if (!bagScreen.isOpen() && !gunScreen.isOpen() && !mapMenu.isOpen() && !(import.meta.env.DEV && isDebug()) && !debugMenu?.isOpen()) pauseMenu.open(getOnline() !== null)
  }

  const touch = isTouch ? new TouchControls(input, itemPictures) : null
  if (touch) {
    touch.onPause = () => input.letGo()
    onLayoutChange(() => touch.rebuild())
    // Leaving the full screen or the page pauses, like Escape on a computer.
    const pause = () => { if (!mapMenu.isOpen() && !isPreparing) input.letGo() }
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) pause() })
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
  }

  function openMenu(screen?: 'online' | 'room') {
    endSession()
    pauseMenu.close()
    preparation++
    isPreparing = false
    loading.hide()
    void mapMenu.show(screen).then(applyMenuSelection)
  }

  connection.onStop = (reason) => {
    if (getOnline()) openMenu('room')
    if (reason === 'host-left') mapMenu.lobby.say('The host left, so the match is over. You are still in the room.')
  }
  connection.onLost = () => {
    if (getOnline() || mapMenu.isOpen()) openMenu('online')
    mapMenu.lobby.say('No connection to the server.')
  }

  async function applyMenuSelection(selection: MenuSelection) {
    // Wait for a click if the browser doesn't hand over the mouse right away.
    input.engaged = false
    void input.capture()
    isPreparing = true
    beginLoading(LOADING_PLANS.nextMatch, selection.mapId, selection.session)
    await applyCharacterSelection(selection.characters)
    // Online, everyone starts with the same props in the same places.
    if (selection.mapId !== currentMapId || selection.session.mode === 'online') {
      await loadMap(selection.mapId)
      await prepareMap()
      await updateMinimap()
    }
    startSession(selection.session)
  }

  startSession(initialSelection.session)

  // ── Frame loop ────────────────────────────────────────────────────────────

  /** How bright smoke and dust look. */
  const daylight = () => weather.current.isDark ? 0.12 : weather.current.rain ? 0.72 : 1
  const playerSounds = createPlayerSounds(audio, player, scene)
  const updateCountdownSound = createCountdownSound(audio)
  // A frame can carry an older time than the one before it when the computer is busy. Never step back.
  let last = performance.now()
  /** Online matches go on while this page can't be seen. */
  createBackgroundTimer((now) => {
    if (!getOnline() || mapMenu.isOpen()) return
    const elapsed = clamp((now - last) / 1000, 0, 0.1)
    last = now
    stepFixedUpdate(elapsed)
    getOnline()?.animate(elapsed)
  })
  let acc = 0
  let frames = 0
  let fpsTimer = 0
  let fps = 0
  function handleFrameInput() {
    updateBag()
    if (!garage.driving) {
      if (input.wasPressed('KeyV')) cam.toggleMode()
      for (const { id, key } of logic.carried) if (input.wasPressed(`Digit${key}`)) {
        throwing.cancel()
        logic.requestSwitch(id)
      }
    }
    if (input.wasPressed('KeyM')) input.letGo()
    const match = getMatch()
    if (input.wasPressed('KeyF') && player.alive) {
      const tookSomething = !garage.driving && match?.pickUp?.()
      if (!tookSomething) garage.toggle()
    }
    if (input.wasPressed('KeyT')) weather.toggleTorch()
    if (input.wasPressed('KeyH') && player.alive) match?.useMedkit?.()
  }

  function stepFixedUpdate(dt: number) {
    acc += dt
    while (acc >= FIXED_DT) {
      const match = getMatch()
      garage.update(FIXED_DT, input, getOnline()?.others ?? getSquad().members)
      if (!player.alive) player.updateDead(FIXED_DT)
      else if (!garage.driving) player.update(FIXED_DT, input, cam)
      if (!garage.driving && player.position.y < FALL_OUT_Y) player.placeAt(getPlayerSpawn())
      // Enemies wait until the player has clicked into the game.
      if (input.engaged || getOnline()) {
        if (match) match.update(FIXED_DT)
        else roam.update(FIXED_DT, nav, gunScreen.isOpen())
      }
      rockets.update(FIXED_DT)
      thrown.update(FIXED_DT)
      physics.step(FIXED_DT)
      acc -= FIXED_DT
      input.endStep()
    }
    // Draw between the last two steps so motion is smooth at any frame rate.
    const alpha = acc / FIXED_DT
    physics.alpha = alpha
    player.interpolate(alpha)
    getSquad().interpolate(alpha)
    garage.animate(dt, alpha)
  }

  /** Red lines around the enemies of a team match. In a battleground nobody helps to find them. */
  function showGlow() {
    const online = getOnline()
    const hasSides = online ? online.hasSides : getMatch()?.state.mode === 'tdm'
    const foes = hasSides ? (online?.others ?? getSquad().members).filter(({ alive, team }) => alive && team !== player.team) : []
    enemyGlow.update(foes.map(({ figure }) => figure), renderer.gl.domElement.height)
  }

  let wasDriving = false
  function updateAnimationAndFx(dt: number) {
    showGlow()
    particles.setLight(daylight())
    handsFree = false
    scene.update(spectator.viewpoint, dt)
    particles.update(dt)
    explosions.update(dt)
    // The driver sits in the car.
    const others = getOnline()?.others ?? getSquad().members
    soft.update(dt, cam.three, garage.driving ? others : [player, ...others], garage.cars, weather.current.rain ? STORM_WIND : 1)
    getMatch()?.animate?.(dt)
    smokeSprites?.update(dt)
    flashSprites?.update(dt)
    if (!player.alive) {
      character.updateDead(player.renderPosition, player.capsuleBottomOffset, dt)
      return
    }

    const isDriving = garage.driving !== null
    if (isDriving && !wasDriving) dropHeld()
    wasDriving = isDriving
    if (isDriving) return
    logic.isProne = player.prone.active
    logic.isLeaning = player.wantedLean !== 0
    if (player.mode === 'hanging' || player.mode === 'climbing') throwing.cancel()
    else throwing.update(dt)
    if (player.mode !== 'hanging' && player.mode !== 'climbing') logic.update(dt)
    const ledgeInfo = player.mode === 'hanging' || player.mode === 'climbing'
      ? { mode: player.mode, yaw: player.ledgeYaw, shimmy: player.ledgeShimmyDir, time: player.ledgeTimer } : undefined
    // Both hands are needed on the wall.
    weapons.setVisible(!ledgeInfo && !throwing.isBusy)
    weapons.update(dt)
    if (ledgeInfo) cam.stopAiming()
    // Looking through a scope, the eye would be inside the head.
    character.object.visible = !cam.scoped
    character.weight.enabled = !cam.isAtHead
    character.update(player.renderPosition, player.velocity, player.grounded, player.jumping, cam.yaw, dt, ledgeInfo, player.capsuleBottomOffset, player.crouching,
      { lean: player.renderLean, sliding: player.slide.active, lying: player.prone.active ? player.prone : null, aiming: logic.isAiming })
    if (ledgeInfo) return
    character.applySpineAim(cam.pitch)
    handsFree = !throwing.isBusy
  }

  /** Once the view is where it will be drawn from: in first person the gun follows it. */
  function holdWeapon(dt: number) {
    if (!handsFree) return
    const id = weapons.getCurrentId()
    const speed = player.grounded && !player.slide.active ? Math.hypot(player.velocity.x, player.velocity.z) : 0
    const target = cam.mode === 'FPP' || (cam.isOverSights && cam.isAtHead) ? firstPersonGun.place(id, cam.three, {
      aim: cam.atSights, yaw: cam.yaw, pitch: cam.pitch, speed, drawn: logic.drawn, reload: logic.reloadProgress,
      running: speed > RUN_SPEED_THRESHOLD && !logic.isAiming,
    }, dt) : null
    character.holdWeapon(weapons.getCurrentObject(), id, target)
  }

  function syncCamera(dt: number) {
    cam.eyeOffset.y = player.eyeOffsetY
    cam.lean = player.renderLean
    const fallen = player.alive ? null : character.fallenAt
    cam.prone = fallen ? 0 : player.prone.share
    cam.pitchRange = player.prone.active ? player.prone.pitchRange : null
    // In a tank the view aims the cannon.
    if (garage.driving && !garage.driving.turret) cam.followChase(garage.driving.cameraYaw, dt, Math.abs(garage.driving.speed) > 2)
    const eyeAnchor = (cam.mode === 'FPP' || cam.ads || cam.nearsEye) && player.alive ? character.getHeadWorldPosition(_eyeTmp) ?? undefined : undefined
    const { watched } = spectator
    cam.watchedYaw = watched?.yaw ?? null
    if (watched) cam.watchDistance = watched.distance
    // As high above the hips as the middle of someone standing, once the view is behind the body.
    if (fallen) _fallenTmp.copy(fallen).y += 0.78 * (1 - Math.exp(-3 * (death?.time ?? 0)))
    cam.update(input, watched?.position ?? (fallen ? _fallenTmp : player.renderPosition), dt, physics, watched?.body ?? player.body, eyeAnchor)
    cam.three.updateMatrixWorld()
    holdWeapon(dt)
    throwing.showPath()
    // The view may just have moved into the head.
    if (cam.scoped) character.object.visible = false
    if (player.alive && isHeadShown === cam.hidesHead) showHead(!cam.hidesHead)
    playerSounds.update(dt, cam.three.position, cam.getForward(_forwardTmp))
    hitFx.eye.copy(cam.three.position)
    weather.update(dt, cam.three, garage.driving, player.alive, () => (getOnline()?.others ?? getSquad().members).flatMap(({ torch }) => torch ?? []))
    if (isPreparing) return
    if (cam.nearsEye && cam.isAtHead && !cam.scoped && !cam.isOverSights) scopeRaise.raise(character.object, weapons.getCurrentObject(), cam.three, cam.scopeView)
    scene.beforeDraw(cam.three)
    debugMenu?.beforeDraw()
    renderer.render(scene.three, cam.three)
    debugMenu?.afterDraw()
    scopeRaise.lower()
  }

  function drawHud(dt: number) {
    frames++
    fpsTimer += dt
    if (fpsTimer >= 0.5) { fps = Math.round(frames / fpsTimer); frames = 0; fpsTimer = 0 }
    if (death) death.time += dt
    const match = getMatch()?.state ?? null
    const online = getOnline()
    updateCountdownSound(input.engaged || online ? match : null)
    hud.mapBox = touch?.mapBox ?? null
    const shown = drawHudFrame({ hud, cam, logic, player, garage, spectator, throwing }, fps, { smoke: { share: smoke.around(cam.three.position), light: daylight() }, match, kills, death, fullMap: input.isDown('Tab'), respawnIn: roam.respawnIn, canPickGuns: canPickGuns(), online: online ?? undefined }, dt)
    touch?.update(input.locked ? { ...shown, isDark: weather.current.isDark, isProne: player.prone.active } : null)
  }

  function frame(now: number) {
    const elapsed = clamp((now - last) / 1000, 0, 0.1)
    last = now
    requestAnimationFrame(frame)

    const inMenu = mapMenu.isOpen()
    const isOnline = getOnline() !== null
    const paused = pauseMenu.isOpen()
    input.muted = (isOnline && paused) || gunScreen.isOpen()
    startPrompt.classList.toggle('hidden', input.engaged || inMenu || paused)
    audio.setAmbience(inMenu ? {} : weather.adjust(scene.surroundings.mixAt(spectator.viewpoint)), paused ? 0.4 : 1)
    const isWaiting = inMenu || (isPreparing && !isOnline)
    if (isWaiting || (paused && !isOnline)) {
      // Drop key presses meant for the menu.
      input.endStep()
      input.endFrame()
    }
    if (isWaiting) {
      touch?.update(null)
      return
    }

    const speed = isOnline ? 1 : paused ? 0 : debugMenu?.timeScale ?? 1
    const dt = elapsed * speed
    handleFrameInput()
    spectator.update(dt)
    stepFixedUpdate(dt)
    spectator.dropMissing()
    renderer.domElement.classList.toggle('is-dead', death !== null && !spectator.watched)
    updateAnimationAndFx(dt)
    syncCamera(dt)
    drawHud(dt)
    input.endFrame()
  }
  requestAnimationFrame(frame)

  // Dev-only handle for the browser console and automated checks.
  if (import.meta.env.DEV) {
    Object.assign(window, { __game: { player, character, cam, input, logic, weapons, scene, physics, getMatch, getSquad, getOnline, spectator, connection, mapMenu, damage, audio, soft, explosions, throwing, thrown, smoke, hitFx, hud, bagScreen, gunScreen, openBag, garage, weather, debugMenu, getNav: () => nav } })
  }
}

main().catch((e) => {
  console.error('[ravok] fatal', e)
})
