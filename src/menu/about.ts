import { el } from './dom'

export const MAKER = 'mshaheerz'

const MAKER_PAGE = 'https://github.com/mshaheerz'
const GAME_PAGE = 'https://github.com/mshaheerz/ravok'
const CC_BY = 'https://creativecommons.org/licenses/by/4.0/'

/** Files by other people, the ones that must be named first. All of them are listed in `CREDITS.md`. */
const CREDITS: Array<[what: string, ...who: Array<string | HTMLElement>]> = [
  ['Map Team deathmatch 1', link('LOWPOLY | FPS | TDM | GAME | MAP by ResoForge', 'https://sketchfab.com/3d-models/lowpoly-fps-tdm-game-map-by-resoforge-d41a19f699ea421a9aa32b407cb7537b'), ', resized, ', link('CC BY 4.0', CC_BY)],
  ['Animations', link('Mixamo', 'https://www.mixamo.com'), ' by Adobe'],
  ['Sniper rifle', link('Bolt Action Rifle 7.62', 'https://polyhaven.com/a/bolt_action_rifle_7_62'), ' by Mateusz Sadek'],
  ['Sky, props and surfaces', link('Poly Haven', 'https://polyhaven.com'), ', ', link('ambientCG', 'https://ambientcg.com'), ' and ', link('Kenney', 'https://kenney.nl')],
  ['Sounds', 'Artists on ', link('OpenGameArt', 'https://opengameart.org')],
  ['Built with', link('Three.js', 'https://threejs.org'), ' and ', link('Rapier', 'https://rapier.rs')],
]

/** Opens beside the game, which goes on. */
function link(text: string, address: string): HTMLAnchorElement {
  const anchor = el('a', '', text)
  anchor.href = address
  anchor.target = '_blank'
  anchor.rel = 'noopener'
  anchor.dataset.nav = ''
  return anchor
}

/** Who made the game, and whose work is in it. */
export function createAbout(): HTMLElement {
  return el(
    'section', 'menu-screen about-screen',
    el('section', 'card',
      el('h2', 'card-title', `Made by ${MAKER}`),
      el('p', '', 'Ravok is a free shooter for the browser, in first and third person. The guns, soldiers and vehicles were made for this game, except the sniper rifle.'),
      el('p', '', 'The code is open source: ', link('Ravok on GitHub', GAME_PAGE), '. More by ', link(MAKER, MAKER_PAGE), '.')),
    el('section', 'card',
      el('h2', 'card-title', 'Credits'),
      el('dl', '', ...CREDITS.map(([what, ...who]) => el('div', '', el('dt', '', what), el('dd', '', ...who)))),
      el('p', '', link('All credits and licenses', `${GAME_PAGE}/blob/main/CREDITS.md`))),
  )
}
