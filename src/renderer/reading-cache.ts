import { lightweight } from './rss-state.ts'
import type { Shelf } from './reading-data.ts'

let database:Promise<IDBDatabase>|undefined
function readingDatabase() {
  return database??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('meshwork-reading',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('library')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
}
export async function loadReading<T>(root:string) {
  const db=await readingDatabase()
  return new Promise<T|undefined>((resolve,reject)=>{
    const request=db.transaction('library').objectStore('library').get([root,''])
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function storeReading(root:string,shelf:Shelf) {
  const db=await readingDatabase()
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('library','readwrite')
    const store=tx.objectStore('library')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
    store.put(lightweight(shelf),[root,''])
  })
}
