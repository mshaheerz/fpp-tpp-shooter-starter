/** Folder the site is served from; the Studio lives at `<root>studio`. */
export const ROOT = location.pathname.replace(/studio(\/(index\.html)?)?$/, '')

export const mapFile = (name: string) => `${ROOT}assets/maps/${name}`
export const propFile = (asset: string) => `${ROOT}assets/kenney/${asset}`
