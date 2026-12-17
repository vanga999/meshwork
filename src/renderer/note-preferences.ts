import { z } from 'zod'
import type { Note } from '../shared/library.ts'

export const icons = ['⭐','📍','🗺️','🚀','💡','🎯','📌','🔥','❤️','✨','✅','🔖',
  '📚','📖','📝','🗓️','📊','📈','💼','💻','🛠️','⚙️','🧪','🧩',
  '🏠','🌱','🌏','☀️','🌙','☕','🎨','🎵','📷','✈️','🏃','🎁'] as const
export const limits = [3,5,10,20] as const
const schema = z.object({
  favorites:z.array(z.string()),
  icons:z.record(z.string(),z.enum(icons)),
  favoriteLimit:z.literal(limits),
  recentLimit:z.literal(limits),
})
export type Preferences = z.infer<typeof schema>
export function defaults():Preferences {
  return {favorites:[],icons:{},favoriteLimit:5,recentLimit:5}
}
export const preferenceKey = (root:string)=>'meshwork.note-preferences:'+root
export function loadPreferences(root:string) {
  try { return schema.parse(JSON.parse(localStorage.getItem(preferenceKey(root)) ?? 'null')) }
  catch { return defaults() }
}

export function favoriteNotes(notes:readonly Note[],prefs:Preferences) {
  const paths=new Map(notes.map(n=>[n.path,n]))
  return prefs.favorites.flatMap(path=>paths.get(path) ?? []).slice(0,prefs.favoriteLimit)
}

// Folder paths include their trailing slash. File operations match one exact path.
export function relocate(prefs:Preferences,from:string,to?:string):Preferences {
  function rename(path:string) {
    if (path!==from && !(from.endsWith('/') && path.startsWith(from))) return path
    return to && to+path.slice(from.length)
  }
  const icons:Preferences['icons']={}
  for (const [path,icon] of Object.entries(prefs.icons)) {
    const dest=rename(path)
    if (dest) icons[dest]=icon
  }
  return {...prefs,icons,favorites:[...new Set(prefs.favorites.map(rename).filter(p=>p!==undefined))]}
}
