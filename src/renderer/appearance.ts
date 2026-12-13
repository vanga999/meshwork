export type Appearance = 'dark' | 'light' | 'system'
const key = 'meshwork.appearance'

export function savedAppearance(): Appearance {
  const value = localStorage.getItem(key)
  return value === 'light' || value === 'system' ? value : 'dark'
}

export function applyAppearance(value: Appearance) {
  document.documentElement.dataset.appearance = value
}

export function saveAppearance(value: Appearance) {
  localStorage.setItem(key, value)
  applyAppearance(value)
}
