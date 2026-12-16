import { createRoot } from 'react-dom/client'
import type { DesktopApi } from '../shared/workflow.ts'
import { applyAppearance, savedAppearance } from './appearance.ts'
import { App } from './app.tsx'
import './style.css'
import './chat.css'

declare global {
  interface Window { meshwork: DesktopApi }
}

import { Notch } from './notch.tsx'

const notch=location.hash==='#notch'
if (notch) document.documentElement.classList.add('notch-window')
else applyAppearance(savedAppearance())
createRoot(document.getElementById('root')!).render(notch ? <Notch/> : <App />)
