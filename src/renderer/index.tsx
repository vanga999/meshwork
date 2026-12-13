import { createRoot } from 'react-dom/client'
import type { DesktopApi } from '../shared/workflow.ts'
import { applyAppearance, savedAppearance } from './appearance.ts'
import { App } from './app.tsx'
import './style.css'
import './chat.css'

declare global {
  interface Window { meshwork: DesktopApi }
}

applyAppearance(savedAppearance())
createRoot(document.getElementById('root')!).render(<App />)
