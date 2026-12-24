# For AI agents

A browser shooter in TypeScript, Three.js and Rapier. `npm run dev` serves the game at http://localhost:5173 and the Map Studio at `/studio`. Run `npx tsc --noEmit` after changing code.

## Making or changing maps

Don't write `*.layout.json` files by hand. Use the map command, which knows the real size of every model:

1. `npm run -s map -- guide` explains the steps and lists every prop. Read it first.
2. `npm run -s map -- list` shows the maps, and `new "Name"` creates one. Don't change a map the user made unless they ask; `new "Name" --copy <map>` gives you your own.
3. Write the steps to a JSON file and run `build <map> <file>`. Work in a few rounds: edge and roads, buildings, cover, then the player and enemies.
4. After each build, fix the listed problems and look at the drawn map. `picture <map> <file.png>` shows the real thing if the dev server is running; add `--view top` for a plan.

New maps are drafts that only the Studio shows. Run `publish <map>` only when the user says the map is finished.

`undo <map>` goes back one build. Play a map at `/?map=<id>`.
