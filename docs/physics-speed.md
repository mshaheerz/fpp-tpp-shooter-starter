# Physics speed

Numbers to compare physics engines with. Measured on 27 December 2026 with

```
npx tsx scripts/physics-bench.ts http://localhost:<old> http://localhost:<new> --rounds 2
```

on a Ryzen 7 4800U laptop, in headless Chrome 159 at 1280×720 without a frame rate limit.
The scene is Pine Valley with 20 bots, 9 cars, 252 map shapes and 280,173 triangles.
Each number is the average of two runs, taken in turns.

| | Rapier 0.14 | Rapier 0.21 | 0.21 with SIMD |
|---|---|---|---|
| One physics step, everything at rest | 2.34 ms | 0.45 ms | 0.35 ms |
| One physics step while playing | 2.65 ms | 0.86 ms | 0.76 ms |
| All physics per frame while playing | 4.8 ms | 1.7 ms | 1.6 ms |
| Frames per second while playing | 40.9 | 46.0 | 45.9 |
| Slowest 5% of frames take at least | 28.8 ms | 26.1 ms | 25.6 ms |
| One ray | 22.8 µs | 15.1 µs | 14.6 µs |
| One capsule sweep down | 34.1 µs | 20.5 µs | 20.1 µs |
| One capsule overlap test | 1015 µs | 8.8 µs | 8.6 µs |
| Building all map shapes | 408 ms | 644 ms | 683 ms |
| Download, gzip | 0.76 MB | 1.65 MB | 1.64 MB |

The game uses the normal 0.21 package: SIMD gains about 0.1 ms per frame, which nobody would notice.
Download sizes are of the package alone, bundled and minified with esbuild.

Compare engines on the same evening and in the same command. The laptop's speed changes with what else
is running, so numbers from different days don't match.

`--json <file>` also saves the paths the player walks, how the car drives and the answers to all queries,
to check that a new engine behaves the same and not only runs faster. Besides that, walk and crouch up the
stairs of Team deathmatch 2 (x -5, z -18), which is the first thing to break.

## Rapier 0.21 against Jolt

The same scene and command, average of two runs each, taken in turns on 27 December 2026.
Jolt is `jolt-physics` 1.1.2 (one thread, no SIMD) behind `src/physics/jolt/`.

| | Rapier 0.21 | Jolt 1.1.2 |
|---|---|---|
| One physics step, everything at rest | 0.51 ms | 0.43 ms |
| One physics step while playing | 0.85 ms | 0.70 ms |
| All physics per frame while playing | 1.63 ms | 1.72 ms |
| Frames per second while playing | 47.2 | 46.5 |
| Slowest 5% of frames take at least | 25.5 ms | 25.6 ms |
| One ray | 15.4 µs | 22.3 µs |
| One capsule sweep down | 20.1 µs | 21.0 µs |
| One capsule overlap test | 8.1 µs | 9.1 µs |
| Building all map shapes | 650 ms | 1125 ms |
| Download, gzip | 1.65 MB | 0.96 MB |

The two runs of one engine differ by up to 2 frames per second, so that difference means nothing.
Jolt needs each map shape twice, because its triangles only stop things from the front.

### Heavy test

Pine Valley, two runs each in turns, 27 December 2026. Steps are averages; crates are 0.8 m boxes without a picture.

| | Rapier 0.21 | Jolt 1.1.2 |
|---|---|---|
| Step, 300 crates falling into a pile | 1.8 ms | 1.8 ms |
| Step, 1000 crates falling into a pile | 4.4 ms | 8.5 ms |
| Slowest step with 1000 crates | 17 ms | 51 ms |
| Step, 1000 crates later on, mostly at rest | 1.6 ms | 0.5 ms |
| Step, ten blasts in a pile of 300 | 7.2 ms | 8.5 ms |
| Step with 21 cars crashing into each other, 9 parked | 7.3 ms | 3.6 ms |
| Frames per second, 40 bots and 30 cars | 36.5 | 38.2 |
| Frames per second, 100 bots and 30 cars | 13.3 | 11.8 |
| The same with 500 crates | 7.8 | 6.8 |
| Memory of the engine at the end | 40 MB | 128 MB, set aside at the start |

Ten game minutes with 20 bots, 69 kills on each: nothing fell out of the map, no bot inside a wall, and the memory
and the number of shapes stayed the same. Blowing up all drums of Industrial Yard three times left nothing broken.

With only 2 mm to sink in, as in the first version, Jolt took 45 ms per step for the 1000 crates and they didn't come to rest.
