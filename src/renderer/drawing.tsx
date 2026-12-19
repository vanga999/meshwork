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

export function Drawing({ root, board, close }: { root:string; board:Board; close(saved:Board):void }) {
  const tr=useText()
  const controls = useRef<DrawingControls>(undefined)
  const saved = useRef(board)
  const version = useRef(0)
  const persisted = useRef(0)
  const closing = useRef(false)
  const running = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [status,setStatus] = useState('Loading…')
  const [error,setError] = useState('')
  const embedded = embeddedPath.test(board.path)

  useEffect(() => {
    function guard(event:BeforeUnloadEvent) {
      if (version.current !== persisted.current || running.current) {
        event.preventDefault()
        event.returnValue = false
      }
    }
    window.addEventListener('beforeunload',guard)
    return () => { clearTimeout(timer.current); window.removeEventListener('beforeunload',guard) }
  },[])

  function changed() {
    version.current++
    setStatus('Unsaved changes')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(),850)
  }

  async function save(exit = false) {
    if (exit) closing.current = true
    if (running.current) return
    clearTimeout(timer.current)
    const api = controls.current
    if (!api || persisted.current === version.current) {
      if (exit) close(saved.current)
      return
    }
    running.current = true
    setStatus('Saving…')
    setError('')
    try {
      do {
        const current = version.current
        const body = api.snapshot()
        let preview: string | undefined
        if (embedded) {
          try { preview = await api.preview() } catch { /* Keep the editable scene even if canvas export fails. */ }
        }
        saved.current = await window.meshwork.saveBoard({root,path:board.path,revision:saved.current.revision,body,preview})
        if (embedded && !preview) saved.current.previewError = 'Drawing saved. PNG export failed.'
        persisted.current = current
      } while (version.current !== persisted.current)
      setStatus('Saved locally')
      if (saved.current.previewError) setError(saved.current.previewError)
      else if (closing.current) close(saved.current)
    } catch (e) {
      setError(errorMessage(e))
      setStatus('Unsaved changes')
    } finally { running.current = false; closing.current = false }
  }

  async function mount(frame:HTMLIFrameElement) {
    try {
      await frame.contentWindow!.mountDrawing(board.body,board.path.split('/').at(-1)!,api => {
        controls.current = api
        setStatus('Saved locally')
      },changed,() => void save())
    } catch (e) { setError(errorMessage(e)) }
  }

  return <Modal className="drawing" title={embedded ? tr("Embedded drawing") : board.path} close={() => void save(true)}>
    <div className="actions">
      <button className="button primary" disabled={status === 'Saving…'} onClick={() => void save(true)}>{tr("Done")}</button>
      <button className="button secondary" disabled={!controls.current || status === 'Saving…'} onClick={() => void save()}>{tr("Save")}</button>
      <small role="status">{tr(status)}</small>
      <span>{tr("Export")}</span>
      {(['excalidraw','png','svg'] as const).map(format => <button key={format} className="button secondary" disabled={!controls.current}
        onClick={() => controls.current?.download(format).catch(e => setError(errorMessage(e)))}>{format === 'excalidraw' ? '.excalidraw' : format.toUpperCase()}</button>)}
    </div>
    {error && <div className="docs-warning" role="alert">{error}
      {version.current !== persisted.current && <button className="button secondary" onClick={() => {
        if (!running.current && window.confirm(tr("Discard unsaved drawing changes?"))) close(saved.current)
      }}>{tr("Discard & close")}</button>}
    </div>}
    <iframe title={tr("Drawing editor")} src="./board.html" onLoad={e => void mount(e.currentTarget)}/>
  </Modal>
}
