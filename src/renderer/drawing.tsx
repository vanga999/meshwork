import { useText } from './language.ts'
import { useEffect, useRef, useState } from 'react'
import { embeddedPath, type Board } from '../shared/boards.ts'
import type { DrawingControls } from './board-editor.tsx'
import { errorMessage, Modal } from './forms.tsx'

// Load Excalidraw in its isolated page without opening an editor or changing the source.
export async function exportDrawingPdf(root:string,board:Board) {
  const frame = document.createElement('iframe')
  frame.hidden = true
  try {
    await new Promise<void>((resolve,reject) => {
      frame.onload = () => resolve()
      frame.onerror = () => reject(new Error('Cannot load drawing renderer.'))
      frame.src = './board.html'
      document.body.append(frame)
    })
    const png = await frame.contentWindow!.drawingPng(board.body)
    await window.meshwork.exportNotePdf({root,path:board.path,revision:board.revision,png})
  } finally { frame.remove() }
}

const drawingTitle = (board:Board) => board.path.split('/').at(-1)!.replace(/\.excalidraw$/i,'')

export function Drawing({ root, board, rename, close }: {
  root:string; board:Board; rename(source:Board,name:string):Promise<Board>; close(saved:Board):void
}) {
  const tr=useText()
  const controls = useRef<DrawingControls>(undefined)
  const saved = useRef(board)
  const title = useRef<HTMLInputElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const composing = useRef(false)
  const version = useRef(0)
  const persisted = useRef(0)
  const closing = useRef(false)
  const running = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [status,setStatus] = useState('Loading…')
  const [error,setError] = useState('')
  const embedded = embeddedPath.test(board.path)

  function titleChanged() {
    return !!title.current && title.current.value !== drawingTitle(saved.current)
  }

  useEffect(() => {
    function guard(event:BeforeUnloadEvent) {
      if (titleChanged() || version.current !== persisted.current || running.current) {
        event.preventDefault()
        event.returnValue = false
      }
    }
    window.addEventListener('beforeunload',guard)
    return () => { clearTimeout(timer.current); window.removeEventListener('beforeunload',guard) }
  },[])

  function changed() {
    version.current++
    scheduleSave()
  }

  function scheduleSave() {
    setStatus('Unsaved changes')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(),850)
  }

  async function save(exit = false) {
    if (exit) { closing.current = true; composing.current = false }
    if (running.current) return
    clearTimeout(timer.current)
    const api = controls.current
    if (persisted.current === version.current && !titleChanged()) {
      if (exit) close(saved.current)
      else if (api && !saved.current.previewError) { setStatus('Saved locally'); setError('') }
      return
    }
    running.current = true
    setStatus('Saving…')
    setError('')
    try {
      // Serialize scene writes and renames so subsequent edits always use the latest path and revision.
      do {
        if (api && version.current !== persisted.current) {
          const current = version.current
          const body = api.snapshot()
          let preview: string | undefined
          if (embedded) {
            try { preview = await api.preview() } catch { /* Keep the editable scene even if canvas export fails. */ }
          }
          saved.current = await window.meshwork.saveBoard({root,path:saved.current.path,revision:saved.current.revision,body,preview})
          if (embedded && !preview) saved.current.previewError = 'Drawing saved. PNG export failed.'
          persisted.current = current
        }
        const input = title.current
        if (input && !composing.current && titleChanged()) {
          const raw = input.value
          const name = raw.trim().replace(/\.excalidraw$/i,'').trim()
          if (!name || name.startsWith('.') || /[\\/:]/.test(name)) throw new Error(tr("Enter a valid drawing name."))
          if (name !== drawingTitle(saved.current)) saved.current = await rename(saved.current,name)
          if (input.value === raw) input.value = name
        }
      } while (version.current !== persisted.current || (!composing.current && titleChanged()))
      if (composing.current && titleChanged()) { setStatus('Unsaved changes'); return }
      setStatus('Saved locally')
      if (saved.current.previewError) setError(saved.current.previewError)
      else if (closing.current) close(saved.current)
    } catch (e) {
      setError(tr(errorMessage(e)))
      setStatus('Unsaved changes')
    } finally { running.current = false; closing.current = false }
  }

  async function mount(frame:HTMLIFrameElement) {
    try {
      await frame.contentWindow!.mountDrawing(board.body,()=>saved.current.path.split('/').at(-1)!,api => {
        controls.current = api
        setStatus('Saved locally')
      },changed,() => void save())
    } catch (e) { setError(tr(errorMessage(e))) }
  }

  const heading = embedded ? tr("Embedded drawing") : <input ref={title} className="note-title"
    aria-label={tr("Drawing name")} placeholder={tr("Untitled")} maxLength={244} defaultValue={drawingTitle(board)}
    onCompositionStart={()=>{ composing.current=true }}
    onCompositionEnd={()=>{ composing.current=false; scheduleSave() }}
    onChange={scheduleSave}
    onBlur={()=>{ if (titleChanged() && !composing.current) void save() }}
    onKeyDown={e=>{
      if (e.nativeEvent.isComposing) return
      if (e.key==='Enter') { e.preventDefault(); void save(); frame.current?.focus() }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='s') { e.preventDefault(); void save() }
      if (e.key==='Escape') {
        e.preventDefault()
        e.currentTarget.value=drawingTitle(saved.current)
        void save()
        frame.current?.focus()
      }
    }}/>
  return <Modal className="drawing" title={heading} close={() => void save(true)}>
    <div className="actions">
      <button className="button primary" onClick={() => void save(true)}>{tr("Done")}</button>
      <button className="button secondary" disabled={!controls.current || status === 'Saving…'} onClick={() => void save()}>{tr("Save")}</button>
      <small role="status">{tr(status)}</small>
      <span>{tr("Export")}</span>
      {(['excalidraw','png','svg'] as const).map(format => <button key={format} className="button secondary" disabled={!controls.current}
        onClick={() => controls.current?.download(format).catch(e => setError(tr(errorMessage(e))))}>{format === 'excalidraw' ? '.excalidraw' : format.toUpperCase()}</button>)}
    </div>
    {error && <div className="docs-warning" role="alert">{error}
      {version.current !== persisted.current && <button className="button secondary" onClick={() => {
        if (!running.current && window.confirm(tr("Discard unsaved drawing changes?"))) close(saved.current)
      }}>{tr("Discard & close")}</button>}
    </div>}
    <iframe ref={frame} title={tr("Drawing editor")} src="./board.html" onLoad={e => void mount(e.currentTarget)}/>
  </Modal>
}
