# Map Studio

The level editor of the game. Run `npm run studio`, or open **http://localhost:5173/studio** while `npm run dev` is running.

## Using it

1. Pick a map in the toolbar, or press **New map** to start an empty one or a copy. Your last map opens by itself.
2. Pick something in the **Place** panel and click the map. `Esc` stops placing.
3. Press **Play** to try the map, and **Save** to write it into the project.

New maps are drafts: the Studio shows them, the game's menus don't. **Publish** puts a finished map in the menus, and **Make draft** takes it out again. The built-in maps are always published.

Every change is kept in the browser until you save it. **Discard** goes back to the saved version. **Save** needs the dev server; use **Export** in a built version.

| Tool | What it does |
|---|---|
| Waypoint | Each click adds a point to a route. Then choose the route in an enemy's **Patrol** setting. |
| Scatter | With a prop picked, places many at once in a circle, with random turns and sizes. |
| Repeat | Copies the selection in a row, e.g. for fences and walls. |
| Align, Space evenly | Line up several selected things. |
| Drop to floor | Puts things on the surface below them. |
| Measure | Click two points to see the distance. |
| Check | Lists mistakes, such as spawns inside walls or patrols without a route. Click one to go to it. |

| Input | Action |
|---|---|
| Drag something | Move it along the floor |
| Drag empty ground | Select with a box |
| `Shift`+click | Add to the selection |
| Middle button / right button / wheel | Turn / move / zoom the view |
| `W` `E` `R` | Move, turn, scale |
| `1` `2` `3` | Player spawn, enemy spawn, waypoint |
| `F` `T` `M` | Focus, view from above, measure |
| `Ctrl+Z` `Ctrl+Y` | Undo, redo |
| `Ctrl+D` `Ctrl+A` `Ctrl+S` | Duplicate, select all, save |
| `Del` | Delete |

## Correcting how guns are held

Press **Guns** in the toolbar, or open http://localhost:5173/studio-guns. It needs the dev server.

1. Pick a soldier, a gun and a view: first or third person, aiming or not.
2. Move and turn the gun, the right hand or the left hand with the sliders, or type a number. **Look from any side** shows the first-person hands from outside.
3. Press **Save**. An open game shows it at once. **Reset** goes back to how the gun was made.

The gun has its own correction for each first-person view and one for third person. A hand's correction counts everywhere. They are kept in `src/weapon/corrections.json`. The knife isn't there, because its hands follow its own animations.

## Building maps with an AI

An AI that can run commands, such as Claude Code, uses the same maps without a mouse. Ask it for a map and it finds its way from `AGENTS.md`:

```
npm run map -- guide                         how to write steps, and all props with their sizes
npm run map -- new "Dust Town" --ground sand
npm run map -- build dust-town steps.json    add things; shows the map as text and lists mistakes
npm run map -- picture dust-town town.png    needs `npm run dev`
npm run map -- undo dust-town                go back to before the last build
npm run map -- publish dust-town             show it in the game's menus
```

An open Studio shows each build at once, unless you have unsaved changes on that map.

With a chat AI, press **AI** in the toolbar: copy the instructions into the chat, and paste its answer back.

A step says what to do in metres, for example `{"do": "line", "prop": "wall", "from": [-20, 0], "to": [20, 0]}`. The steps only change the layout file, so you can edit the result by hand and let the AI continue from there.

## Code

`src/studio/index.ts` wires everything together. `state.ts` holds what is being edited, `actions.ts` everything the user can do to it, and `history.ts` undo and redo. Call `commit()` after an edit; the panels and overlays then redraw themselves.

`scripts/studio-plugin.ts` serves the page at `/studio` and writes saved layouts. `src/maps/mapScenes.ts` describes each map for both the game and the Studio. `src/maps/build/` turns steps into layouts and finds mistakes, for both the Studio and `scripts/map.ts`.

New props go in `src/studio/catalog.ts`; the palette and the AI guide both read it.

**New map** adds an entry to `src/maps/customMaps.json` and a layout file in `public/assets/maps/`. To remove such a map, delete both. An optional menu picture goes in `public/assets/maps/previews/<id>.webp`.
