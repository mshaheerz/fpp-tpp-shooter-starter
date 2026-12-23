import { MAPS } from '../maps'
import { getMapScene, type MapScene } from '../maps/mapScenes'
import { createMap } from './session'
import { state } from './state'
import { messageOf, toast } from './toast'

/** The "New map" dialog. */

const GROUND_SIZE = 220

export function initNewMap() {
  const dialog = document.getElementById('new-map-modal') as HTMLDialogElement
  const form = document.getElementById('new-map-form') as HTMLFormElement
  const submit = document.getElementById('new-map-create') as HTMLButtonElement
  const button = document.getElementById('new-map-btn')!
  // Only the dev server can write files.
  button.hidden = !import.meta.env.DEV
  button.addEventListener('click', () => {
    form.reset()
    document.getElementById('new-map-copy')!.textContent = `Copy of ${MAPS.find(({ id }) => id === state.mapId)?.name ?? 'this map'}`
    dialog.showModal()
  })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const name = String(data.get('name')).trim()
    if (!name) return
    const isCopy = data.get('start') === 'copy'
    const scene: MapScene | undefined = isCopy
      ? getMapScene(state.mapId)
      : { kind: 'props', groundSize: GROUND_SIZE, groundColor: Number(data.get('start')) }
    if (!scene) return
    submit.disabled = true
    try {
      // The page reloads with the new map open.
      await createMap(name, scene, isCopy)
    } catch (error) {
      dialog.close()
      toast(`Could not create the map: ${messageOf(error)}`, true)
    } finally {
      submit.disabled = false
    }
  })
}
