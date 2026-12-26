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
