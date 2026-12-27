import { drawMap, summarize } from '../maps/build/overview'
import { writeGuide } from '../maps/build/guide'
import { applySteps, ASSETS } from '../maps/build/steps'
import { playAreaOf } from '../maps/mapScenes'
import { findProblems, loadedBounds } from './check'
import { commit, setEntities } from './history'
import { buildLayout, createEntities } from './layout'
import { loadModel } from './models'
import { state } from './state'
import { setRaceTrack } from './view'
import { messageOf, toast } from './toast'

/**
 * The "AI" dialog, for chat AIs that can't run `npm run map`: copy the
 * instructions into the chat, and paste the steps it answers with.
 */
export function initAi() {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
  const dialog = byId<HTMLDialogElement>('ai-modal')
  const wish = byId<HTMLTextAreaElement>('ai-wish')
  const steps = byId<HTMLTextAreaElement>('ai-steps')
  const result = byId('ai-result')
  const copy = byId<HTMLButtonElement>('ai-copy')
  const build = byId<HTMLButtonElement>('ai-build')

  byId('ai-btn').addEventListener('click', async () => {
    result.textContent = ''
    dialog.showModal()
    // The sizes of all props are part of the instructions. Load them now, as
    // browsers only allow copying right after a click.
    copy.disabled = build.disabled = true
    await Promise.allSettled(ASSETS.map(loadModel))
    copy.disabled = build.disabled = false
  })

  copy.addEventListener('click', () => {
    navigator.clipboard.writeText(writeInstructions(wish.value)).then(
      () => toast('Copied. Paste it into the chat with your AI.'),
      () => { result.textContent = 'The browser did not allow copying.' },
    )
  })

  build.addEventListener('click', async () => {
    try {
      const { layout, notes } = applySteps(buildLayout(), findSteps(steps.value), loadedBounds)
      setEntities(createEntities(layout))
      state.soft = layout.soft
      setRaceTrack(layout.raceTrack)
      commit()
      const problems = await findProblems()
      const report = [...notes, ...problems.map(({ text }) => text)]
      if (report.length) {
        result.textContent = `Built, but look at this. You can give it to your AI:\n${report.join('\n')}`
        return
      }
      steps.value = ''
      dialog.close()
      toast('Built. Press Ctrl+Z to undo it.')
    } catch (error) {
      result.textContent = `Nothing was built. Give this to your AI:\n${messageOf(error)}`
    }
  })
}

function writeInstructions(wish: string): string {
  const layout = buildLayout()
  const playArea = playAreaOf(state.mapId)
  return [
    writeGuide(loadedBounds),
    `## The map now\nCharacters can walk up to ${playArea} m from the middle.\n${summarize(layout)}\n\n${drawMap(layout, loadedBounds, playArea)}`,
    `## What to do\n${wish.trim() || 'Ask me what the map should be like.'}\nAnswer with the JSON list of steps only.`,
  ].join('\n\n')
}

/** The list of steps in an answer that may have text or a code block around it. */
function findSteps(answer: string): unknown {
  const text = answer.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1)
  if (!text) throw new Error('There are no steps in the text. They are a JSON list that starts with [ and ends with ].')
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`The steps are not valid JSON: ${messageOf(error)}`)
  }
}
