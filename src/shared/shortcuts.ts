import { z } from 'zod'

export const icons = ['⭐','📍','🗺️','🚀','💡','🎯','📌','🔥','❤️','✨','✅','🔖',
  '📚','📖','📝','🗓️','📊','📈','💼','💻','🛠️','⚙️','🧪','🧩',
  '🏠','🌱','🌏','☀️','🌙','☕','🎨','🎵','📷','✈️','🏃','🎁'] as const

export const shortcutFile = 'meshwork.shortcuts.json'
const path = z.string().max(1024).regex(/\.md$/i).refine(value =>
  !value.includes('\\') && value.split('/').every(part=>part && !part.startsWith('.')))
const paths = z.array(path).refine(values=>new Set(values).size===values.length)
export const shortcuts = z.strictObject({
  version:z.literal(1),
  favorites:paths,
  pins:paths,
  icons:z.record(path,z.enum(icons)),
})
export const shortcutWrite = z.strictObject({
  root:z.string().min(1), revision:z.string().length(64).nullable(), data:shortcuts,
})
export type Shortcuts = z.infer<typeof shortcuts>
export type ShortcutSnapshot = {revision:string; data:Shortcuts}
