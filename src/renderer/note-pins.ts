import { noteFolder } from '../shared/library.ts'

const key = (root:string) => 'meshwork.note-pins:'+root

export function loadPins(root:string) {
  try {
    const paths:unknown = JSON.parse(localStorage.getItem(key(root)) ?? '[]')
    if (Array.isArray(paths) && paths.every(p=>typeof p==='string')) return new Set<string>(paths)
  } catch { /* Keep documents accessible if preferences cannot be read. */ }
  return new Set<string>()
}

export function storePins(root:string,pins:Set<string>) {
  localStorage.setItem(key(root),JSON.stringify([...pins]))
}

export function renamePins(pins:Set<string>,from:string,to:string) {
  return new Set([...pins].map(p=>p===from || (from.endsWith('/') && p.startsWith(from)) ? to+p.slice(from.length) : p))
}

export function folderPins<T extends {note:{path:string}}>(items:T[],pins:Set<string>,scope:string) {
  const pinned:T[]=[], rest:T[]=[]
  for (const item of items) {
    const path=item.note.path
    if (pins.has(path) && noteFolder(path)===scope) pinned.push(item)
    else rest.push(item)
  }
  const order=new Map([...pins].map((path,i)=>[path,i]))
  pinned.sort((a,b)=>order.get(a.note.path)!-order.get(b.note.path)!)
  return {pinned,rest}
}
