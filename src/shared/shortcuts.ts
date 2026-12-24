import { z } from 'zod'

export const icons = ['⭐','📍','🗺️','🚀','💡','🎯','📌','🔥','❤️','✨','✅','🔖',
  '📚','📖','📝','🗓️','📊','📈','💼','💻','🛠️','⚙️','🧪','🧩',
  '🏠','🌱','🌏','☀️','🌙','☕','🎨','🎵','📷','✈️','🏃','🎁',
  '🏭','🤖','🦾','🏗️','🧱','🧰',
  '🔧','🔩','🪛','🔌','🔋','⚡',
  '🖥️','⌨️','🖱️','💾','🗄️','🌐',
  '📡','🛰️','🧠','🐛','🔒','🔑',
  '📁','🗂️','📋','📄','📎','✏️',
  '💬','🗣️','👥','🤝','📣','📞',
  '📅','⏰','⏳','⏱️','🔔','🏁',
  '🟢','🟡','🔴','⚠️','❌','🚧',
  '🔍','🧭','🧮','📉','💰','🧾',
  '🎓','🏆','🥇','🧬','🔬','🔭',
  '📦','🚚','🚗','🚲','🚆','🚢',
  '🏔️','🏝️','⛺','🌈','☁️','❄️',
  '🌲','🌵','🌻','🍀','🍁','🌸',
  '🐶','🐱','🐼','🦊','🐳','🦋',
  '🍎','🍔','🍜','🍰','🍵','🍺',
  '🎧','🎤','🎬','🎮','🎸','🎹',
  '⚽','🏀','🏋️','🏊','🧘','🩺',
  '😀','😎','🤔','👍','🎉','💎'] as const

export const shortcutFile = 'meshwork.shortcuts.json'
const relative = z.string().max(1024).refine(value =>
  !value.includes('\\') && value.split('/').every(part=>part && !part.startsWith('.')))
const path = relative.regex(/\.md$/i)
const paths = (item:typeof path) => z.array(item).refine(values=>new Set(values).size===values.length)
export const shortcuts = z.strictObject({
  version:z.literal(1),
  favorites:paths(path),
  pins:paths(relative.regex(/\.(md|excalidraw)$/i)),
  icons:z.record(path,z.enum(icons)),
})
export const shortcutWrite = z.strictObject({
  root:z.string().min(1), revision:z.string().length(64).nullable(), data:shortcuts,
})
export type Shortcuts = z.infer<typeof shortcuts>
export type ShortcutSnapshot = {revision:string; data:Shortcuts}
