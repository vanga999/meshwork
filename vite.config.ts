import { cpSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react(), {
    name: 'offline-drawing-fonts',
    writeBundle() {
      for (const dir of ['cmaps','standard_fonts']) cpSync('node_modules/pdfjs-dist/'+dir,'dist/renderer/'+dir,{recursive:true})
      cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', 'dist/renderer/fonts', { recursive:true })
    },
  }],
  build: {
    outDir: 'dist/renderer',
    rollupOptions: { input: { index:'index.html', board:'board.html' } },
  },
})
