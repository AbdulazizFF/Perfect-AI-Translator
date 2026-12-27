// Separate from translation memory so clearing cached pages never deletes credentials.
export async function deviceKey(id: string, value?: CryptoKey): Promise<CryptoKey | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('local-credentials', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('keys')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  try {
    return await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction('keys', value ? 'readwrite' : 'readonly')
      const keys = tx.objectStore('keys')
      const request = value ? keys.put(value, id) : keys.get(id)
      tx.oncomplete = () => resolve(value ?? request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
