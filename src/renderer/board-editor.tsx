import './board-assets.ts'
import { withBoardTags } from '../shared/boards.ts'
import { savedLanguage } from './language.ts'
import { createRoot } from 'react-dom/client'
import { Excalidraw, MainMenu, exportToCanvas, exportToSvg, loadFromBlob, serializeAsJSON } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, LibraryItems } from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'

type Format = 'png' | 'svg' | 'excalidraw'
export type DrawingControls = {
  snapshot(): string
  preview(): Promise<string>
  download(format: Format, tags:string[]): Promise<void>
}
declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string
    drawingPng(body: string): Promise<string>
    mountDrawing(body: string, name: () => string, ready: (api: DrawingControls) => void, change: () => void, save: () => void): Promise<void>
  }
}

window.drawingPng = async body => {
  const {elements,appState,files} = await loadFromBlob(new Blob([body],{type:'application/json'}),null,null)
  const canvas = await exportToCanvas({elements:elements ?? [],appState:appState ?? {},files:files ?? null,maxWidthOrHeight:2560,exportPadding:24})
  return canvas.toDataURL('image/png').split(',')[1]
}

window.mountDrawing = async (body,name,ready,change,save) => {
  const language=savedLanguage()
  const data = await loadFromBlob(new Blob([body],{ type:'application/json' }),null,null)
  let api: ExcalidrawImperativeAPI
  let previous: string | undefined
  const scene = () => ({ elements:api.getSceneElements(), appState:api.getAppState(), files:api.getFiles() })
  const snapshot = () => serializeAsJSON(api.getSceneElements(),api.getAppState(),api.getFiles(),'local')
  const controls: DrawingControls = {
    snapshot,
    async preview() {
      const canvas = api.getSceneElements().length
        ? await exportToCanvas({...scene(),maxWidthOrHeight:1400,exportPadding:20})
        : document.createElement('canvas')
      return canvas.toDataURL('image/png').split(',')[1]
    },
    async download(format,tags) {
      const a = document.createElement('a')
      a.download = name().replace(/\.excalidraw$/i,'')+'.'+format
      if (format === 'png') a.href = (await exportToCanvas({...scene(),maxWidthOrHeight:4096})).toDataURL()
      else {
        const svg = format === 'svg'
        const blob = new Blob([svg ? (await exportToSvg(scene())).outerHTML : withBoardTags(snapshot(),tags)],{type:svg ? 'image/svg+xml' : 'application/json'})
        a.href = URL.createObjectURL(blob)
        setTimeout(() => URL.revokeObjectURL(a.href),30000)
      }
      a.click()
    },
  }
  window.addEventListener('keydown',event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      event.stopImmediatePropagation()
      save()
    }
  },true)
  const items = MainMenu.DefaultItems
  const libraryKey = 'meshwork-drawing-library'
  let libraryItems: LibraryItems = []
  try { libraryItems = JSON.parse(localStorage.getItem(libraryKey) ?? '[]') } catch { /* Start with an empty library. */ }
  createRoot(document.getElementById('root')!).render(
    <Excalidraw initialData={{...data,libraryItems,scrollToContent:true}} excalidrawAPI={value => { api = value }}
      langCode={language} aiEnabled={false}
      UIOptions={{canvasActions:{loadScene:false,saveToActiveFile:false,export:false}}}
      onLibraryChange={items => {
        try { localStorage.setItem(libraryKey,JSON.stringify(items)) }
        catch { window.alert(language==='en' ? 'Unable to save the library locally. Export a copy.' : '图库未能保存到本机，请导出图库副本。') }
      }}
      onLinkOpen={(_,event) => event.preventDefault()}
      onChange={(elements,state,files) => {
        if (!api || state.isLoading) return
        const key = JSON.stringify([elements.filter(e => !e.isDeleted).map(e => [e.id,e.version,e.versionNonce]),
          Object.keys(files),state.viewBackgroundColor,state.gridModeEnabled,state.gridSize,state.gridStep])
        const initial = previous === undefined
        const changed = previous !== key
        previous = key
        if (initial) {
          ready(controls)
          document.querySelector<HTMLElement>('.excalidraw')?.focus({preventScroll:true})
        }
        else if (changed) change()
      }}>
      <MainMenu>
        <MainMenu.Item onSelect={save}>{language==='en' ? 'Save' : '保存'}</MainMenu.Item>
        <items.CommandPalette/><items.SearchMenu/><items.Help/><items.ClearCanvas/>
        <MainMenu.Separator/><items.ToggleTheme/><items.ChangeCanvasBackground/>
      </MainMenu>
    </Excalidraw>
  )
}
