/**
 * Unsaved Map Studio work, kept in the browser (IndexedDB) per map. The game
 * reads it too when the Studio launches it.
 */

const DB_NAME = 'map-studio'
const DB_VERSION = 1
const STORE_NAME = 'layouts'

/** Drafts without this were made when the Studio showed GLB maps at the wrong size. */
const DRAFT_FORMAT = 2

interface DraftRecord {
  mapId: string
  json: string
  updatedAt: number
  format?: number
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'mapId' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode)
      const request = run(tx.objectStore(STORE_NAME))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

/** Save a draft. Rejects if the browser can't store it. */
export async function saveLayoutToIndexedDB(mapId: string, json: string): Promise<void> {
  const record: DraftRecord = { mapId, json, updatedAt: Date.now(), format: DRAFT_FORMAT }
  await withStore('readwrite', (store) => store.put(record))
}

/** Load a map's draft, or null if there is none. */
export async function loadLayoutFromIndexedDB(mapId: string): Promise<string | null> {
  return (await loadDraft(mapId))?.json ?? null
}

export async function loadDraft(mapId: string): Promise<{ json: string; isOldFormat: boolean } | null> {
  try {
    const record = await withStore<DraftRecord | undefined>('readonly', (store) => store.get(mapId))
    return record ? { json: record.json, isOldFormat: record.format !== DRAFT_FORMAT } : null
  } catch (error) {
    console.warn('[storage] could not read the draft of', mapId, error)
    return null
  }
}

export async function deleteLayoutFromIndexedDB(mapId: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(mapId))
}
