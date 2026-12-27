/** Filled shapes, in a box of 24 by 24. */
const solid = (path: string) => `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${path}"/>`
const head = (x: number, y: number, r = 2.5) => `<circle fill="currentColor" stroke="none" cx="${x}" cy="${y}" r="${r}"/>`
/** The body of a person, from thick lines. */
const limbs = (path: string, width = 3) => `<path stroke-width="${width}" d="${path}"/>`

/** Drawings on the buttons, in a box of 24 by 24. */
const DRAWINGS = {
  fire: `<g transform="rotate(45 12 12)">${solid('M8.8 9.5C8.8 5.5 10.4 2.6 12 1c1.6 1.6 3.2 4.5 3.2 8.5zM8.8 10.7h6.4v8.6H8.8zM8 20.4h8v2.4H8z')}</g>`,
  aim: '<circle cx="12" cy="12" r="7.6"/><path d="M12 1.4v6M12 16.6v6M1.4 12h6M16.6 12h6"/><circle fill="currentColor" stroke="none" cx="12" cy="12" r="1.5"/>',
  jump: head(14.6, 3.6) + limbs('M13.2 8.2L11 13.4M12.6 8.6l5 .8 2-3M12.4 8.6L8 9.6 6 6.8M11 13.4l4.6 1.8-1 4.4M11 13.4l-3 3.4-4.4-.6', 2.7) + '<path stroke-width="1.8" d="M8 22.4h9"/>',
  crouch: head(14.6, 5.2) + limbs('M12.8 10l-3.4 5.4M13 10.4l4.6 2.6M9.4 15.4l6-.6v6.4M9.4 15.6l-3 5.4H4', 3),
  lie: head(19.4, 10.6) + limbs('M15.6 14.4l-7 1.4-6.4.6M15.6 14.6l1.8 3.2h3.2M8.6 16l-3.4 2.8', 3) + '<path stroke-width="1.6" d="M2 21.6h20"/>',
  peekLeft: head(8, 4.8) + limbs('M9.4 9.6l4.4 5.6M9.4 10.2L6 14M13.8 15.2v6.4M13.8 15.4l4.4 1.6v4.6', 3) + '<path stroke-width="2" d="M3.8 7.4L1.4 9.8l2.4 2.4"/>',
  peekRight: head(16, 4.8) + limbs('M14.6 9.6l-4.4 5.6M14.6 10.2L18 14M10.2 15.2v6.4M10.2 15.4l-4.4 1.6v4.6', 3) + '<path stroke-width="2" d="M20.2 7.4l2.4 2.4-2.4 2.4"/>',
  reload: `<path stroke-width="2.4" d="M4.2 14.6a8.4 8.4 0 1 0 1-7.4"/>${solid('M2.6 2.6l1 7.4 6.6-3.2z')}${solid('M9.6 8.2h4.6l1.2 7.8h-4.6z')}`,
  bag: '<path d="M9 4.6V3.8a1.6 1.6 0 0 1 1.6-1.6h2.8A1.6 1.6 0 0 1 15 3.8v.8"/>'
    + solid('M5.6 10.4C5.6 6.8 8 4.6 12 4.6s6.4 2.2 6.4 5.8v1.4H5.6zM5.6 13.2h2.6v2h1.6v-2h4.4v2h1.6v-2h2.6v7.4a1.8 1.8 0 0 1-1.8 1.8H7.4a1.8 1.8 0 0 1-1.8-1.8zM8.4 17.2v3.4h7.2v-3.4z')
    + solid('M2.2 14.8c0-1 .8-1.6 2-1.6v7.2c-1.2 0-2-.6-2-1.6zM21.8 14.8c0-1-.8-1.6-2-1.6v7.2c1.2 0 2-.6 2-1.6z'),
  view: head(7.4, 6.6, 3) + solid('M2 20.6c0-6 1.8-9.4 5.4-9.4s5.4 3.4 5.4 9.4z') + '<path stroke-width="2" d="M15.6 8h6M19 5.2L21.8 8 19 10.8M21.6 16h-6M18.2 13.2L15.4 16l2.8 2.8"/>',
  pause: solid('M6 4h4.2v16H6zM13.8 4H18v16h-4.2z'),
  torch: solid('M3.2 14.2l7-7 6.6 6.6-1.6 1L9.4 20.6a2 2 0 0 1-2.8 0L3.2 17.2a2 2 0 0 1 0-3z').replace('d="', 'transform="translate(-.6 1.2)" d="') + '<path stroke-width="1.9" d="M14.6 7.4l2-3.8M17 10l4-1.8M16.2 8.2l4.4-4.2"/>',
  medkit: solid('M8.4 6V4.6A1.8 1.8 0 0 1 10.2 2.8h3.6a1.8 1.8 0 0 1 1.8 1.8V6h4.2A1.8 1.8 0 0 1 21.6 7.8v11.4a1.8 1.8 0 0 1-1.8 1.8H4.2a1.8 1.8 0 0 1-1.8-1.8V7.8A1.8 1.8 0 0 1 4.2 6zM10.2 6h3.6V4.6h-3.6zM10.6 9.2v2.9H7.7v2.8h2.9v2.9h2.8v-2.9h2.9v-2.8h-2.9V9.2z'),
  pickUp: solid('M10.4 2.4h3.2v7h4.2L12 15.6 6.2 9.4h4.2z') + '<path stroke-width="2.6" d="M3.4 15v5.6h17.2V15"/>',
  car: solid('M6.6 5h10.8l2.4 5.2 1.8 1.2v6.8h-2.4a2.7 2.7 0 0 1-5.4 0h-3.6a2.7 2.7 0 0 1-5.4 0H2.4v-6.8l1.8-1.2zM8 7l-1.4 3.4h10.8L16 7z') + head(7.5, 18.2, 1.7) + head(16.5, 18.2, 1.7),
  getOut: solid('M3 2.6h10.4v3.8h-2.6v11.2h2.6v3.8H3z') + '<path stroke-width="2.8" d="M12.6 12h8M17 7.8l4.2 4.2-4.2 4.2"/>',
  guns: solid('M1.4 8.4h4.8l1.6-1.2h6.4v1.2h8.4v2.2h-6l-.4 1.6h-2.6l1.2 5h-3l-1.4-5H9l-1.2 4.2H5.2l.6-3.6-4.4 1.6z'),
  changeGuns: solid('M1.4 5.6h4.2L7 4.6h5.6v1h7v2h-5l-.4 1.4H12l1 4.2h-2.6L9.2 9H8.2l-1 3.4H4.8l.6-2.8-4 1.4z') + '<path stroke-width="2.2" d="M9.6 18.8h11.6M18 15.6l3.4 3.2-3.4 3.2"/>',
  left: '<path stroke-width="3.4" d="M15.4 4l-8 8 8 8"/>',
  right: '<path stroke-width="3.4" d="M8.6 4l8 8-8 8"/>',
  gas: '<path stroke-width="3.2" d="M5 12.6l7-7 7 7M5 19.6l7-7 7 7"/>',
  brake: '<path stroke-width="3.2" d="M5 4.4l7 7 7-7M5 11.4l7 7 7-7"/>',
  handbrake: '<circle cx="12" cy="12" r="6.2" stroke-width="2.2"/><path stroke-width="2.2" d="M4.4 5.2a10.4 10.4 0 0 0 0 13.6M19.6 5.2a10.4 10.4 0 0 1 0 13.6"/><path stroke-width="2.6" d="M12 8.8v3.4M12 15.2v.1"/>',
  cannon: solid('M1.8 13.6h3.4l1.8-4h6l.8 1.4h8.8v2.4h-8.2l.6 2.2H1.8zM3.6 16.8h15.2a2.3 2.3 0 0 1 0 4.6H3.6a2.3 2.3 0 0 1 0-4.6z'),
  machineGun: [3.4, 9.8, 16.2].map((x) => solid(`M${x} 10c0-3 .9-5.2 2.2-6.6 1.3 1.4 2.2 3.6 2.2 6.6zM${x} 11.2h4.4v7H${x}zM${x - 0.4} 19.2h5.2v1.8h-5.2z`)).join(''),
  grenade: solid('M9.6 3h4.8v3.2H9.6zM12 7.2c4 0 6.4 2.9 6.4 7S15.8 22 12 22s-6.4-3.7-6.4-7.8 2.4-7 6.4-7zM8.6 11.4v1.7h6.8v-1.7zM8.2 15.8v1.7h7.6v-1.7z') + '<path stroke-width="2" d="M14.4 4h3.2l2.8 6.4"/><circle cx="6.6" cy="4.8" r="2" stroke-width="1.6"/>',
  smoke: solid('M9 9.6h6.4a1.4 1.4 0 0 1 1.4 1.4v9.6a1.4 1.4 0 0 1-1.4 1.4H9a1.4 1.4 0 0 1-1.4-1.4V11A1.4 1.4 0 0 1 9 9.6zM9.4 13.2v3.2H15v-3.2z')
    + solid('M8 7.8a2.9 2.9 0 0 1-.8-5.6 3.7 3.7 0 0 1 6.6-.4 3 3 0 0 1 4.4 2.4 2 2 0 0 1-.4 3.6z'),
  knife: solid('M21.6 2.4c.6 5.4-2.6 9.8-8.2 13.2l-3-3C13.8 8 17.4 4 21.6 2.4zM9.4 12.4l4.2 4.2-1.2 1.2-1.5-1.5-4.7 4.7a2 2 0 0 1-2.8 0l-.4-.4a2 2 0 0 1 0-2.8l4.7-4.7L8.2 13.6z'),
  cancel: '<path stroke-width="3.4" d="M5 5l14 14M19 5L5 19"/>',
  more: '<path stroke-width="3.2" d="M5 15.4l7-7 7 7"/>',
} as const
export type IconName = keyof typeof DRAWINGS

export const icon = (name: IconName) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${DRAWINGS[name]}</svg>`
