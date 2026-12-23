/** A file name for a map, e.g. "My Map!" is `my-map`, or `my-map-2` if taken. */
export function newMapId(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'map'
  let id = base
  for (let number = 2; taken.some((other) => other.toLowerCase() === id); number++) id = `${base}-${number}`
  return id
}
