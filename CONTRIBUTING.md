# Contributing

Thanks for helping. Bug reports, ideas, maps, sounds and code are all welcome, and small changes are as useful as large ones.

## Reporting a bug or an idea

Open an [issue](https://github.com/mshaheerz/fpp-tpp-shooter-starter/issues/new/choose). For a bug, say what you did, what happened, and which map, mode and browser you used. A screenshot or the errors from the browser's console (F12) help a lot.

Found a security problem? Follow [SECURITY.md](SECURITY.md) instead.

## Setting up

You need [Node.js](https://nodejs.org) 20.19 or newer.

```
git clone https://github.com/<your name>/fpp-tpp-shooter-starter.git
cd fpp-tpp-shooter-starter
npm install
npm run dev
```

The game is at http://localhost:5173 and the Map Studio at http://localhost:5173/studio. The [README](README.md#how-it-works) explains how the systems work and where the code is.

## Changing code

1. For a larger change, open an issue first, so nobody works on the same thing or in a direction that won't be merged.
2. Make a branch from `main`, and keep it to one subject.
3. Follow the style of the code around it. Put numbers that tune the game in named constants, with their unit.
4. Check the types and the build:
   ```
   npm run build
   ```
5. Play it. There are no automated tests, so try what you changed. Depending on the change, that means:
   - both views (V)
   - a small map and Pine Valley
   - an online room, with a second browser window as the other player
6. Open a pull request that says what changed and how you tried it. Add a screenshot or short video for anything that can be seen.

Useful addresses while testing, such as `/?map=scrap-yard&tdm=6`, are in the [README](README.md#starting-from-a-link).

## Adding or changing a map

Use the [Map Studio](studio/README.md), or `npm run map -- guide` on the command line. Please don't edit `*.layout.json` files by hand.

- Run **Check** in the Studio, or `npm run map -- check <map>`, and fix what it lists.
- Make cover at least 1.3 m high, so a crouching player is hidden behind it.
- Keep slopes under 50° and steps under 0.4 m, so players can walk them.

## Adding models or sounds

Only add files whose license allows use in a game and sharing in a public repository. CC0 is the simplest. Add the source and license to [CREDITS.md](CREDITS.md) in the same pull request. Files without a known source can't be merged.

## Using AI tools

That's fine. [AGENTS.md](AGENTS.md) has instructions for them. Read and play what you send in, because you answer for it.

## License

By contributing, you agree that your code is released under the project's [Apache License 2.0](LICENSE), and guns, soldiers and vehicles you make for the game under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Everyone here is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
