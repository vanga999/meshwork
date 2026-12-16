import { prepareImage } from './note-paste.ts'

export type QuickImage = { png:Blob; thumbnail:string }

// Keep draft screenshots local until the note is saved. The library may sync to iCloud.
export function draftImages(root:string, images?:QuickImage[]):Promise<QuickImage[]> {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('meshwork.quick-notes',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('images')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      const tx=db.transaction('images',images?'readwrite':'readonly')
      const store=tx.objectStore('images')
      const read=images ? undefined : store.get(root)
      if (images?.length) store.put(images,root)
      else if (images) store.delete(root)
      tx.oncomplete=()=>resolve(images ?? read?.result ?? [])
      tx.onabort=()=>reject(tx.error)
      db.close()
    }
  })
}

export async function quickImage(file:File):Promise<QuickImage> {
  let thumbnail=''
  const png=await prepareImage(file,bitmap=>{
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,160/Math.max(bitmap.width,bitmap.height))
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const context=canvas.getContext('2d')
    if (!context) throw new Error('Cannot create thumbnail.')
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
    thumbnail=canvas.toDataURL()
  })
  return {png:new Blob([png],{type:'image/png'}),thumbnail}
}
