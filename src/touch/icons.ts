/** Drawings on the buttons, in a box of 24 by 24. */
const DRAWINGS = {
  fire: '<path d="M8 21v-9l4-8 4 8v9z"/><path d="M8 16h8"/>',
  aim: '<circle cx="12" cy="12" r="7"/><path d="M12 2v7M12 15v7M2 12h7M15 12h7"/>',
  jump: '<path d="M12 20V6M6 11l6-6 6 6"/>',
  crouch: '<circle cx="14" cy="5" r="2.2"/><path d="M13 9l-4 4 6 2-3 6M9 13l-3 6"/>',
  lie: '<circle cx="4.5" cy="13" r="2.2"/><path d="M8 14h9l5 2M9 17h6"/>',
  peekLeft: '<path d="M18 20V9a4 4 0 0 0-4-4H5M9 1L5 5l4 4"/>',
  peekRight: '<path d="M6 20V9a4 4 0 0 1 4-4h9M15 1l4 4-4 4"/>',
  reload: '<path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5"/>',
  bag: '<path d="M6 9h12v12H6zM9 9V6a3 3 0 0 1 6 0v3M9 14h6"/>',
  view: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  torch: '<path d="M8 3h8l-2 6v12h-4V9zM8 6h8"/>',
  medkit: '<path d="M4 7h16v13H4zM9 7V4h6v3M12 10v7M8.5 13.5h7"/>',
  pickUp: '<path d="M12 3v10M8 9l4 4 4-4M4 14v6h16v-6"/>',
  car: '<path d="M3 17v-5l2.5-1L8 6h8l2.5 5 2.5 1v5zM5.5 11h13"/><circle cx="7.5" cy="17.5" r="2"/><circle cx="16.5" cy="17.5" r="2"/>',
  getOut: '<path d="M13 4H4v16h9M9 12h12M17 8l4 4-4 4"/>',
  guns: '<path d="M2 9h20v4h-9l-1 5H7l1-5H2z"/>',
  changeGuns: '<path d="M2 8h17v4h-8l-1 4H6l1-4H2zM22 8v3M14 20h7M18.5 17l3 3-3 3"/>',
  left: '<path d="M15 4l-8 8 8 8"/>',
  right: '<path d="M9 4l8 8-8 8"/>',
  gas: '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>',
  brake: '<path d="M6 5l6 6 6-6M6 11l6 6 6-6"/>',
  handbrake: '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.5"/>',
  cannon: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  machineGun: '<path d="M5 20v-8l2-4 2 4v8zM15 20v-8l2-4 2 4v8z"/>',
} as const
export type IconName = keyof typeof DRAWINGS

export const icon = (name: IconName) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${DRAWINGS[name]}</svg>`
