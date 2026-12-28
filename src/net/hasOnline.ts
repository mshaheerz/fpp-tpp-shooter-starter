/** Game sites such as itch.io only serve files, so the build for them can't reach the rooms. */
export const HAS_ONLINE = import.meta.env.MODE !== 'game-sites'
