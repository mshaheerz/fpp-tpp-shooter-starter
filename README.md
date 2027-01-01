# Ravok: a multiplayer browser shooter built with Three.js

Ravok is an open source **first-person and third-person shooter (FPS / TPS) that runs in the browser, on computers and phones**, written in TypeScript with [Three.js](https://threejs.org) and the [Rapier](https://rapier.rs) physics engine. It has online multiplayer rooms, a battle royale mode, bots that take cover, drivable cars and a tank, a race track, weather, ragdolls, foot IK and its own map editor. Play it, learn from it, or use it as a starter for your own web game.

**[Play the demo](https://fpp-tpp-shooter-starter.vercel.app)** · [Run it yourself](#quick-start) · [Play on a phone](#playing-on-a-phone) · [Play with friends](#playing-online) · [How it works](#how-it-works) · [Contribute](CONTRIBUTING.md) · [Support](#support-ravok)

The demo is for playing alone against bots. Online rooms need the [game's own server](#playing-online).

![Third-person view of a soldier aiming at an explosion in the Scrap Yard map, which throws a bot through the air](docs/images/hero.webp)

## Quick start

You need [Node.js](https://nodejs.org) 20.19 or newer.

```
git clone https://github.com/mshaheerz/ravok.git
cd ravok
npm install
npm run dev
```

Open http://localhost:5173, choose **Play**, pick a mode and a map, and press **Start**. All models, animations and sounds are included.

## Features

| | |
|---|---|
| **Two views** | Switch between first and third person at any time. Both show the same body and weapon, and bullets go to the crosshair in both. |
| **Movement** | Sprint, slide, crouch, lie down and crawl, lean out of cover, jump, climb ledges, walk up stairs and stand still on slopes. |
| **Foot IK** | Feet stand on the real ground, tilted like its surface, on stairs, slopes and kerbs. |
| **Weight** | Characters lean into turns, catch a sudden stop with their feet and bend their knees when they land. |
| **Ragdolls** | The dead fall by physics, pushed by the bullet, blast or car that hit them, and drop their gun. |
| **Combat** | Two rifles, a bolt-action sniper rifle, pistol, knife and rocket launcher, headshots, explosions that spare those behind cover, crates that break, and sparks, dust or blood where a bullet hits. |
| **Grenades and smoke** | Hold the throw and see where it will land. Smoke hides you from bots too. |
| **Loadout** | Pick two main guns, your soldier and the enemies' soldier in the menu. After dying, pick other guns. |
| **Scopes and bag** | Fit a 2x, 3x, 4x or 8x sniper scope and look through it. Carry, swap and drop guns, scopes, ammunition and med kits. |
| **Smart bots** | They see, hear, warn each other, hide behind cover, peek, suppress and flank. |
| **Four modes** | Free roam, Team deathmatch, Battleground with loot and a shrinking zone, and Training. |
| **Online multiplayer** | Rooms for up to 10 people on computers and phones, joined with a link. Bots fill the empty places, and those who are out watch the others. |
| **Phones** | Touch controls you can arrange yourself, menus that fit a small screen, and tilting the phone to aim. |
| **Vehicles** | Eight cars and trucks and a tank with a cannon. Drive them, crash them, run people over, or shoot them until they blow up. |
| **Race track** | Timed laps in the Training Ground, with your last and best time on the screen. |
| **Cloth and ropes** | Flags, nets, washing lines, tyre swings and punching bags move in the wind and give way to people, cars and bullets. |
| **Weather and time of day** | Clear day, a photographed sky with real clouds, sunset, night, rain, fog and rainy night. At night, bots carry torches, which give them away, and they see less far. |
| **Bounced light** | Sunlight bounces off walls and ground, so shade is brighter near sunlit surfaces and rooms are darker inside. |
| **Graphics settings** | Low, medium and high, or your own mix of light, shadows, moving cloth, resolution and view distance. Low suits phones and slow computers. |
| **Sound** | Recorded gunshots, steps and impacts, with distance, direction and travel time. |
| **Map Studio** | A visual map editor in the browser, a page to correct how guns are held, and a command that lets an AI build maps. |
| **Our own models** | The soldiers, most guns and all vehicles were made for this game, by scripts you can change. |

## Screenshots

| First person | Through the 8x sniper scope |
|---|---|
| ![First-person view firing a VX-9 at running bots in the Scrap Yard](docs/images/first-person.webp) | ![Round scope picture with a dummy and targets at 50 and 75 metres](docs/images/scope.webp) |
| **Driving in a Battleground** | **The tank firing its cannon** |
| ![Driving a red pickup truck between road barriers in Pine Valley](docs/images/driving.webp) | ![Tank on a road in Pine Valley with an explosion in front of it](docs/images/tank.webp) |
| **Aiming a grenade** | **Smoke hides what is behind it** |
| ![Soldier with a raised grenade, a red line that shows its path and a countdown](docs/images/grenade.webp) | ![White smoke across the grenade yard, with dummies in front of it](docs/images/smoke.webp) |
| **Bots with torches at night** | **The menu on a phone** |
| ![Soldier in the dark Scrap Yard while the torches of bots light up a wall](docs/images/torches.webp) | ![The main menu on a phone held sideways](docs/images/phone-menu.webp) |
| **A timed lap on the race track** | **The whole map with the next safe zone (Tab)** |
| ![White race car on the race track, coming up to a bend, with the lap time on top](docs/images/race-track.webp) | ![Map of Pine Valley with roads, houses, woods and the safe zone circle](docs/images/battleground-map.webp) |
| **Choosing a mode and a map** | **Choosing guns and soldiers** |
| ![Play page of the menu with four modes, five maps and the match options](docs/images/menu.webp) | ![Loadout page with four main guns and a soldier](docs/images/loadout.webp) |

**One place in six kinds of weather:** real clouds, sunset, night, rain, fog and rainy night.

![Six views of one road with real clouds, at sunset, night, rain, fog and rainy night](docs/images/weather.webp)

## Modes and maps

The menu only shows the maps that suit the chosen mode.

Before free roam and team deathmatch, offline or online, you pick two main guns from the AK-47, VX-9, sniper rifle and rocket launcher. The pistol, the knife, two grenades and two smoke grenades always come along.

- **Free roam**: fight the guards placed on the map, and come back after dying.
- **Team deathmatch**: you against a squad of bots, one life per round. A thin red line around enemies helps you tell them from your team; it doesn't show through walls.
- **Battleground**: everyone for themselves on a large map. You start with a pistol and a knife, find the rest, and stay inside the shrinking safe zone. The last one alive wins. Once you are out, you can watch the others until the end.
- **Training**: every gun and scope with endless rounds and grenades, targets up to 200 m away and dummies that come back. Nobody shoots at you. All nine vehicles stand at the race track, which times your laps.

| Map | Modes | What it's like |
|---|---|---|
| Pine Valley | Free roam, Battleground | Farms, a factory and pine woods between hills, with cars on the roads |
| Scrap Yard | Free roam, Team deathmatch | Tight lanes between walls, containers and wrecks |
| Training Ground | Training | A firing range, courses for sliding, leaning and climbing, a parkour area with beams and hanging bridges, a yard for grenades, and a race track |
| Shooting Range | Free roam, Team deathmatch | Crossroads with targets, crates and barrels |
| Suburban Street | Team deathmatch | Close fights between houses, gardens and fences |
| Industrial Yard | Team deathmatch | An open yard with low cover, ringed by factories |
| Team deathmatch 1 | Team deathmatch | A walled arena with containers and ramps |

Maps made in the Studio are drafts, which the menu leaves out until you press **Publish** there. Those with a play area of 120 m or more, measured from the middle, are offered for Battleground and get cars. Smaller ones are offered for Team deathmatch.

### Starting from a link

| Address | What it does |
|---|---|
| `/?map=pine-valley` | Free roam on a map, without the menu |
| `/?map=training-ground` | Training |
| `/?map=scrap-yard&tdm=6` | Team deathmatch against 6 bots (up to 12) |
| `/?map=pine-valley&battleground=25` | Battleground with 25 opponents (up to 40) |
| `&weather=night` | Also `clouds`, `sunset`, `rain`, `fog`, `rainyNight` or `random` |
| `/?join=ABCDE` | Join an online room |

## Controls

| Key | Action |
|---|---|
| W A S D | Move |
| Mouse, left button | Look, fire |
| Right button | Hold to aim, in first person through the scope if the gun has one. In third person a quick click opens the scope and another closes it |
| **V** | **Switch between first and third person** |
| Shift | Sprint |
| Ctrl / C | Crouch, or slide while sprinting (can be turned off in the settings) |
| Z | Lie down and crawl, or get up |
| Q / E (hold) | Lean left / right, also through a scope |
| G | Take a grenade in the hand, or put it away. Hold the left button to pull the pin and aim, and let go to throw. It blows up 5 seconds after the pin is out |
| X | The same for a smoke grenade, which has no countdown in the hand |
| Space | Jump (hold for full height) |
| 1 / 2 | Your two main guns |
| 3 / 4 | Pistol, knife (in Training, 5 and 6 are the other two main guns) |
| B | Bag: fit scopes, change guns, drop things. After dying or between rounds: pick other guns |
| R | Reload |
| F | Pick up (Battleground), get into or out of a vehicle |
| Left / right mouse in a tank | Cannon / machine gun |
| H | Use a med kit (Battleground) |
| T | Torch or headlights, at night |
| Tab | Hold to see the whole map, and the players online |
| Left / right click, or arrow keys, after dying | Watch the next / previous player still alive; the mouse looks around |
| Esc / M | Pause: resume, restart, settings, quit to menu |

**Climbing:** press Space in front of something up to 2.45 m high. Depending on its height you step up, push yourself up with your hands or climb it. Running at something low takes you over it, and windows are climbed through. At a taller wall, hold W while in the air to grab its edge and climb. Let go of W to stay hanging, then use A / D to move along, W or Space to climb up, and S or Ctrl to drop.

**Driving:** W A S D to drive, Space for the handbrake.

**Your own way:** the settings let you tap instead of hold to aim and lean, aim while leaning, and change how wide the view is and how far the camera stands behind you.

## Playing on a phone

![Third-person fight on a phone, with a stick on the left and round buttons on the right](docs/images/phone.webp)

Open the game in the phone's browser and hold it sideways. The first tap fills the screen. The whole game is there: all modes, online rooms, cars and the tank.

| Touch | What it does |
|---|---|
| Stick on the left | Move. Push it far to sprint, in any direction |
| Drag on the right side, or drag the fire or aim button | Look around |
| Crouch while sprinting | Slide |
| Aim or peek | Tap to start and stop, or hold for only that long |
| Grenade | Tap to take it in the hand. Hold fire to aim, let go to throw. The arrow next to it has smoke and the knife |
| Small map | Tap to see the whole map |

**Your own layout:** in **Settings**, **Controls**, choose **Arrange the buttons** to move them, make them larger or fainter, or hide them, with one layout for walking and one for driving. **Export** saves the layout as a file, and **Import** loads it on another phone.

**Aiming by tilting:** turn on **Gyro** in **Settings**, **Sensitivity**, always or only while aiming. Looking around, aiming and scopes each have a speed of their own.

| Arranging the buttons | Choosing guns |
|---|---|
| ![The layout screen with all touch buttons, and sliders for their size and how visible they are](docs/images/phone-layout.webp) | ![Loadout page on a phone, with the power and speed of each gun](docs/images/phone-loadout.webp) |

Phones start on low graphics and with smaller pictures, to save memory. If yours is fast, raise the quality in the settings. It has been played on Android; iPhones are not tested yet.

## Playing online

![Online room with two teams and the match settings](docs/images/online-lobby.webp)

Choose **Play online**, type a name and press **Make a room**. Friends open the room's link, or type its five letters. Whoever made the room is the host: they choose the mode, map, weather and number of bots, and press **Start**.

- **Team deathmatch**: pick the blue or the red team; bots fill the empty places. Those who die watch until the next round.
- **Battleground**: play together as one squad, or each alone. Loot, cars and the safe zone are the same for everyone.

When the host leaves, the match ends and the others stay in the room.

### Hosting

`npm run dev` hosts rooms too, but only for your own computer. For others, build the game and run its server:

```
npm run build
npm start
```

This serves the game and its rooms on port 8080 (set `PORT` for another).

- **Same network:** friends open `http://<your computer's address>:8080`.
- **Over the internet, from your computer:** a [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) gives you a temporary public link, without an account. Install `cloudflared` once, then run `npm run online`: it builds the game, starts the server and shows the link. Ctrl + C stops both.
- **On a public server:** run the same two commands on one with WebSocket support and HTTPS, as a single process. Hosts that only serve files can't run rooms.

Never put `npm run dev` on the internet: the Map Studio in it can write files.

### Who does what in a match

The server only passes messages on, so it needs very little power. The host's browser runs the bots, the rules and everyone's health.

```mermaid
sequenceDiagram
    autonumber
    participant H as Host's browser
    participant S as Room server
    participant F as Friend's browser
    H->>S: Make a room
    S-->>H: Room code
    F->>S: Join with the code
    H->>S: Start
    S-->>H: Start
    S-->>F: Start
    F->>H: Map loaded
    H->>F: Bots, cars, loot, health, score
    loop During the match
        H->>F: Own soldier, 20 times a second
        F->>H: Own soldier, 20 times a second
        H->>F: Bots, zone and score, 10 times a second
        F->>H: I hit someone
        H->>F: Their new health
    end
```

After the start, every message between the two browsers still goes through the server. Everyone moves their own soldier and decides what their own bullets hit, so aiming never feels delayed. The other side of that is trust: someone who changes the game on their own computer could cheat, so play with people you know.

Others are drawn about a tenth of a second late ([Timeline.ts](src/net/Timeline.ts)), so there is nearly always a newer position to move towards and they walk smoothly on an uneven connection.

## How it works

```mermaid
flowchart TB
    subgraph IN[Input]
        KEYS[Keyboard and mouse]
        NET[Other players]
    end
    subgraph SIM[Simulation, 60 steps a second]
        PLAYER[Player movement]
        AI[Bots]
        CARS[Cars]
        MODE[Mode rules]
        RAPIER[(Rapier physics)]
    end
    subgraph FIGHT[Combat]
        WEAPON[Weapons]
        DAMAGE[Damage and health]
    end
    subgraph OUT[Every frame]
        ANIM[Animation and IK]
        FX[Particles and sound]
        THREE[Three.js picture]
        HUD[HUD and minimap]
    end
    KEYS --> PLAYER & CARS & WEAPON
    NET --> MODE
    PLAYER & AI & CARS <--> RAPIER
    MODE --> AI
    WEAPON & AI & CARS --> DAMAGE
    DAMAGE --> MODE
    WEAPON & DAMAGE --> FX
    PLAYER & AI --> ANIM --> THREE
    FX --> THREE
    MODE & DAMAGE --> HUD

    classDef input fill:#ffc233,stroke:#b8860b,color:#141d2b
    classDef sim fill:#2f6fb5,stroke:#1d4a7a,color:#ffffff
    classDef fight fill:#c2452d,stroke:#7f2a1a,color:#ffffff
    classDef out fill:#2f8f57,stroke:#1c5a36,color:#ffffff
    class KEYS,NET input
    class PLAYER,AI,CARS,MODE,RAPIER sim
    class WEAPON,DAMAGE fight
    class ANIM,FX,THREE,HUD out
```

[main.ts](src/main.ts) connects these systems and runs the frame loop. Physics and rules run in fixed steps, so the game plays the same at any frame rate. Each picture is drawn between the last two steps, so movement is smooth on fast displays.

### Foot IK

Animation clips are made for flat ground. On stairs, one foot would float and the other would sink in. [LegIK.ts](src/character/LegIK.ts) corrects the legs after the animation:

![The same pose on stairs, without foot IK both feet are level and without support, with it each foot stands on its own step](docs/images/foot-ik.webp)

*Left: the animation alone. Right: with foot IK, each foot stands on its own step.*

```mermaid
flowchart TD
    A[Put back last frame's bones] --> B[Play the animation clips]
    B --> C[Look for ground<br/>under each foot]
    C --> D{Good footing?}
    D -->|Yes| E[Raise or lower the foot<br/>and tilt it]
    D -->|No, or in the air| F[Ease back to the clip]
    E --> G[Lower the hips until<br/>the lower foot can reach]
    F --> G
    G --> H{Crouching?}
    H -->|Yes| I[Lower the body until<br/>the head is hidden]
    H -->|No| J
    I --> J[Bend thigh and shin<br/>to reach the target]
    J --> K[Turn the spine to aim]

    classDef step fill:#2f6fb5,stroke:#1d4a7a,color:#ffffff
    classDef ask fill:#ffc233,stroke:#b8860b,color:#141d2b
    classDef ik fill:#2f8f57,stroke:#1c5a36,color:#ffffff
    class A,B,K step
    class D,H ask
    class C,E,F,G,I,J ik
```

- **Two-bone solve.** Hip, knee and ankle form a triangle with known sides, so the knee's place follows from the law of cosines. It keeps bending the way it does in the clip.
- **Swinging feet stay free.** The higher a foot is lifted in the clip, the less it tilts, so walking still looks like walking.
- **Limits.** A foot reaches at most 0.42 m up or down, and steep surfaces don't count as footing.
- **Smooth.** Feet and hips ease towards the ground instead of jumping from step to step.
- **Everyone has it.** The player and other people online always use it. Bots use it within 25 m, and whenever they crouch, to save time.

The same code keeps a crouching head at 1.15 m, so crates of 1.3 m really hide you.

### Animation

Each layer adds to the one before it:

| Layer | What it does | Code |
|---|---|---|
| Legs | Blends walk, run, strafe, crouch and jump clips at the speed of the movement | [CharacterAnimator.ts](src/character/CharacterAnimator.ts) |
| Arms | Holds, fires and reloads the weapon while the legs keep moving | [UpperBodyLayer.ts](src/character/UpperBodyLayer.ts) |
| Knife | Guard, slash and thrust, posed in code instead of loaded from files | [knifeClips.ts](src/character/knifeClips.ts) |
| Feet | Foot IK, and crouching low enough | [LegIK.ts](src/character/LegIK.ts) |
| Spine | Bends and twists the chest so the weapon points at the crosshair | [SpineAim.ts](src/character/SpineAim.ts) |

First person is the same body seen from the head bone, with the head hidden. Third person moves the camera behind the shoulder, and closer when a wall is in the way.

The hands are fitted to the gun last: [HandGrip.ts](src/character/HandGrip.ts) closes them around whichever gun it is, for every soldier. In first person, each gun has its own places at rest and at the eye ([firstPersonHolds.ts](src/weapon/firstPersonHolds.ts)).

### Ragdolls

When someone dies, [Ragdoll.ts](src/character/Ragdoll.ts) turns the body into connected parts in the physics engine. It carries on with the speed it had, and gets a push where the bullet hit. The muscles let go within about half a second, or at once after a headshot.

To save time, at most six bodies fall like this at once, and the others play a death animation. A body that has come to rest costs nothing more.

### Slopes, stairs and ledges

The player is a capsule in the physics engine. While it stands on the ground, gravity is off and its height follows the surface, so it never slides down a slope or bounces on stairs ([ground.ts](src/player/ground.ts)).

| | Limit |
|---|---|
| Steepest slope to stand on | about 53° |
| Tallest step to walk up | 0.4 m |
| Jump height | 1.1 m |

![Soldier hanging from the edge of a red container](docs/images/ledge.webp)

What is in the way is measured first ([obstacle.ts](src/player/obstacle.ts)): its height, its depth, the room above it and the ground behind it. That decides how the player gets onto, over or through it ([climbMotion.ts](src/player/climbMotion.ts)), and hands and feet are placed on it ([ClimbPose.ts](src/character/ClimbPose.ts)). Taller edges can be grabbed and climbed ([ledge.ts](src/player/ledge.ts)). Standing at an edge, the feet look for solid ground ([foothold.ts](src/character/foothold.ts)). The numbers are in [movementConstants.ts](src/player/movementConstants.ts).

### Bots

![A bot kneeling behind a wooden crate with its rifle ready](docs/images/enemy-cover.webp)

```mermaid
stateDiagram-v2
    [*] --> Patrol
    Patrol --> Search: hears a shot or a warning
    Patrol --> Combat: sees a target
    Search --> Combat: sees a target
    Search --> Patrol: finds nothing
    Combat --> Search: loses the target
    Combat --> Patrol: target is dead

    state Combat {
        state "Run to cover" as RunToCover
        [*] --> Open
        Open --> RunToCover: finds a hiding place
        Open --> Flank: teammates keep the target busy
        RunToCover --> Hide
        Hide --> Peek: waited or reloaded
        Peek --> Hide: burst is over
        Hide --> RunToCover: been here too long
        Hide --> Open: target came close or went quiet
        Flank --> RunToCover: reached the side
    }
```

- **Senses:** bots need a clear line of sight and a moment to notice you. Distance, darkness, rain and fog all help you hide.
- **Cover:** [cover.ts](src/ai/cover.ts) tests places nearby with rays, and picks one that hides a crouching body and still allows a shot over or around it.
- **Teamwork:** at most half of those fighting you go around the side while the rest keep shooting. A close miss makes them duck.
- **In Battleground** they also fight each other, look for one another and run from the edge of the zone.

All the numbers are in [enemyConstants.ts](src/ai/enemyConstants.ts).

### The safe zone

Each new circle lies inside the last one. Outside it you lose health every second ([SafeZone.ts](src/modes/SafeZone.ts)).

| Stage | Wait | Shrinks for | Radius afterwards, of the play area | Damage per second |
|---|---|---|---|---|
| 1 | 50 s | 45 s | 62% | 1 |
| 2 | 40 s | 35 s | 38% | 2 |
| 3 | 35 s | 30 s | 21% | 4 |
| 4 | 30 s | 25 s | 10% | 7 |
| 5 | 25 s | 20 s | 3.5% | 10 |
| 6 | 20 s | 20 s | 0 | 14 |

### Weapons

| | Damage | Magazine | Rounds per minute | Reload |
|---|---|---|---|---|
| AK-47 | 35 | 30 | 600 | 2.4 s |
| VX-9 | 26 | 30 | 780 | 2.2 s |
| Sniper rifle | 90 | 5 | 45 | 3.2 s |
| M7 rocket launcher | by its explosion | 1 | 60 | 3 s |
| Pistol | 24 | 15 | 360 | 1.6 s |
| Knife | 60 | | 130 | |

A headshot does 2.5 times the damage, and a vest takes half of a hit until it is used up. The rifles take every scope and the pistol the 2x; the rocket launcher has a sight of its own. Each weapon's numbers, and how it sits in the hand, are in [WeaponData.ts](src/weapon/WeaponData.ts). To change how a gun is held, use the Studio's [Guns page](#correcting-how-guns-are-held).

### Cloth and ropes

Cloth is a net of points that pull on each other, moved by gusts of wind ([PointCloth.ts](src/soft/PointCloth.ts)). People and cars push it aside, and bullets make it twitch. Footballs, tyres and loose sandbags are bodies in the physics engine.

None of it stops anyone or gives cover, so each computer in an online match moves its own. Cloth more than 70 m away or out of sight stands still.

### Light

three.js lights a surface from the sun and the sky, but not from the wall next to it. The game works out that light itself ([src/light/](src/light)):

- **Working it out:** once a map is loaded, workers follow rays from a grid of points about 1.5 m apart, or more on big maps, and let the light bounce three times ([bakeBounce.ts](src/light/bakeBounce.ts)). It takes a few seconds in the background, and then the light fades in.
- **Drawing it:** the result is three small 3D textures. Every material reads them at its own place, so soldiers and cars are lit by it too ([bounceShader.ts](src/light/bounceShader.ts)).

It can be turned off in the settings, and for one map with `bouncedLight: false` in [mapScenes.ts](src/maps/mapScenes.ts). Maps without realistic surfaces don't use it.

## Map Studio

| In the Studio | The same view in the game |
|---|---|
| ![The Map Studio with the Scrap Yard open, props on the left and simple models on the map](docs/images/map-studio.webp) | ![The Scrap Yard from the same place in the game, with realistic walls, crates and sand](docs/images/map-in-game.webp) |

The Studio shows simple models; the game gives them their realistic look.

A map editor for props, spawns and patrol routes. Run `npm run studio`, or open http://localhost:5173/studio while `npm run dev` is running. The [Studio guide](studio/README.md) explains every tool.

New maps are drafts, which the game's menus leave out until you press **Publish**. Until you save, your work stays in the browser, and only the Studio's **Play** button uses it.

An AI can build maps too. One that runs commands, such as Claude Code, uses `npm run map -- guide`; for a chat AI, press **AI** in the Studio.

```mermaid
flowchart LR
    YOU[You, in the Studio] --> LAYOUT
    AI[An AI, with steps in metres] --> BUILD[npm run map -- build]
    BUILD --> CHECK{Mistakes?}
    CHECK -->|Lists them| AI
    CHECK -->|None| LAYOUT[(Layout file)]
    LAYOUT --> GAME[Game]
    LAYOUT --> YOU

    classDef who fill:#ffc233,stroke:#b8860b,color:#141d2b
    classDef tool fill:#2f6fb5,stroke:#1d4a7a,color:#ffffff
    classDef result fill:#2f8f57,stroke:#1c5a36,color:#ffffff
    class YOU,AI who
    class BUILD,CHECK tool
    class LAYOUT,GAME result
```

### Correcting how guns are held

![The Guns page with a soldier aiming a VX-9, and sliders for the gun and both hands](docs/images/guns-page.webp)

Press **Guns** in the Studio, or open http://localhost:5173/studio-guns. Pick a soldier, a gun and a view, and move the gun and each hand with sliders. **Save** writes the corrections into the project, and an open game shows them at once. It works in development only.

### Generated layouts

`npm run layouts` generates the first versions of Shooting Range, Suburban Street and Industrial Yard again. It **overwrites** what was saved for them since, including their ramps, platforms and hills.

## Project layout

```
src/
├── main.ts        Connects everything; the frame loop
├── Player.ts      Movement of the player's capsule (more in player/)
├── Camera.ts      First-person, third-person, driving and death views
├── Scene.ts       Loads maps, light and props
├── player/        Ground, stairs, crouching, crawling, sliding, leaning, ledges
├── character/     Models, animation, foot IK, hands, aiming, ragdolls
├── weapon/        Weapon data, shooting, scopes, how guns are held, knife, grenades
├── ai/            Bots: senses, cover, squads, pathfinding, damage
├── modes/         Team deathmatch, Battleground, Training, laps, watching others
├── net/           Online matches
├── vehicle/       Cars, trucks and the tank; see them all at /vehicles/ with `npm run dev`
├── touch/         Touch buttons, their layout, and tilting to aim
├── soft/          Cloth, ropes, and things that lie around
├── light/         Light that bounces between surfaces
├── weather/       Time of day, rain, fog, torches
├── audio/         Sounds, surroundings, footsteps
├── particle/      Muzzle flashes, hits, explosions, smoke
├── maps/          Map list and loader; realistic/ makes surfaces, props and plants,
│                  build/ turns steps into maps
├── studio/        Map Studio and its Guns page
├── menu/, ui/     Menus, loadout, bag, online lobby, loading screen, minimap, styles
├── setup/         Joins the systems for main.ts
└── debug/         Debug menu and other tools for development
server/            Serves the built game and its online rooms
scripts/           Map command, model tools, dev server plugins; models/ makes the
                   guns and soldiers in Blender
public/assets/     Models, animations, sounds and map layouts
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server with the game, rooms and Studio |
| `npm run build` | Checks the types and builds into `dist/` |
| `npm run build:game-sites` | Makes `ravok-game-sites.zip` for sites such as itch.io, without the Map Studio and online play |
| `npm start` | Serves the built game and online rooms |
| `npm run online` | Builds and serves the game, with a public Cloudflare link |
| `npm run studio` | Opens the Map Studio |
| `npm run map` | Builds maps from the command line |
| `npm run structures` | Makes the ramp, stairs, container and hill models again |
| `npm run slim-animations` | Removes the unused body copies from animation files |
| `npm run inspect-glb <file>` | Lists the animations and bones in a model |

**Debug menu:** copy `.env.example` to `.env`, run `npm run dev` and press N in the game. It changes light, shadows, sky, haze, camera and more while you play, and shows how much work each picture is. Each option can also start with a value from `.env`, and **Copy changes for .env** writes those lines for you. It works in development only: a build leaves the menu out, whatever `.env` says.

`?debug` shows the older tools (F7 for player physics, F8 for the weapon in the hand), also in development only, and `?nav` draws where bots can walk.

**Size:** the code is about 2.1 MB compressed on the first load, of which Rapier is 1.7 MB and Three.js 175 KB. Models and sounds come on top, and each map loads when it is chosen. [physics-speed.md](docs/physics-speed.md) has measurements of the physics engine.

## Making it your own

- **A new map:** use the Studio's **New map**, then press **Publish** when it is finished to show it in the menu.
- **A new character:** change [soldier.py](scripts/models/soldier.py), which builds the three soldiers in [Blender](https://www.blender.org), or add a Mixamo-rigged `.glb` to `public/assets/character/` and an entry in [characterRegistry.ts](src/character/characterRegistry.ts). It uses the existing animations. After adding animations of your own, run `npm run slim-animations`, or each one downloads a whole body with it.
- **A new weapon model:** change [guns.py](scripts/models/guns.py), or replace a file in `public/assets/weapons/`. Then set its length and grip in [WeaponData.ts](src/weapon/WeaponData.ts) and the places of the hands in [weaponHolds.ts](src/weapon/weaponHolds.ts).
- **Other weather:** add an entry to [conditions.ts](src/weather/conditions.ts).

## Contributing

Bug reports, ideas, maps and code are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to start. If you find the project useful, a star helps others find it.

## Support Ravok

Ravok is free. If you enjoy it, you can help pay for its development:

- [Buy me a coffee](https://buymeacoffee.com/mshaheerz)
- [Play or donate on itch.io](https://mshaheerz.itch.io/ravok)

A star on GitHub, or telling a friend about the game, helps too.

## License and credits

You may use, change and sell what you make from this project, as long as you give credit.

| What | License | What you must do |
|---|---|---|
| The code | [Apache License 2.0](LICENSE) | When you share a copy or a changed version, include the license, keep the credit in [NOTICE](NOTICE), and mark the files you changed |
| The guns, soldiers and vehicles made for this game | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Name the author, link to the license and say what you changed |
| The sniper rifle, animations, sounds, surfaces and other files by other people | Their own, listed in [CREDITS.md](CREDITS.md) | Follow each file's license |

Copies taken while the project was under the MIT license stay under MIT.

### How to credit

Copy this into your README, your website or your game's credits:

```md
Based on [Ravok](https://github.com/mshaheerz/ravok) by mshaheerz (code: Apache 2.0, models: CC BY 4.0).
```

For plain text, such as a credits screen:

```text
Based on Ravok by mshaheerz
https://github.com/mshaheerz/ravok
Code: Apache 2.0. Models: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
```

The code's license asks for the credit in the files you share, not on the screen. Showing it in your game too is appreciated.
