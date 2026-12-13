import { Backlinks, LinkTargetDialog, Targets } from './targets.tsx'
import type { TargetWrite } from '../shared/targets.ts'
import { createPortal } from 'react-dom'
import { FolderDialog, FolderPicker } from './folders.tsx'
import { Drawing } from './drawing.tsx'
import { boardLink, checkBoard, embeddedPath, emptyBoard, maxBoardBytes, type Board } from '../shared/boards.ts'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Pin, PinOff, Copy, Target, FolderInput, FolderPlus, FolderPen, ChevronDown, BookOpen, Ellipsis, PencilRuler, Upload, CalendarDays, FolderOpen, ListChecks, Plus, RefreshCw, Play, Trash2 } from 'lucide-react'
import { libraryFolders, calendarTitle, setCalendarTitle, isCalendarNote, noteTitle, noteFolder, noteLabel, actions, toggleAction, type Library, type Note } from '../shared/library.ts'
import { dayKey, reschedule, type Action, type ItemSource, type PlannerPage } from '../shared/planner.ts'
import type { Task } from '../shared/workflow.ts'
import { LibraryTools, type ToolSlots } from './library-tools.tsx'
import { Planner } from './planner.tsx'
import { DialogForm, errorMessage } from './forms.tsx'
import { folderPins, loadPins, renamePins, storePins } from './note-pins.ts'
import './documents.css'

const MarkdownPreview = lazy(() => import('./markdown-preview.tsx'))
const folder = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
const title = (path: string) => path.slice(folder(path).length, -3)
const isTag = (scope:string) => scope.startsWith('#') && !scope.endsWith('/')
const tags = (body: string) => Array.from(body.matchAll(/(?:^|\s)(#[\p{L}\p{N}_-]+)/gu), m => m[1])

function noteSummary(body: string) {
  return body.replace(/^# .*\n/, '').replace(/ <!--mw:.*?-->/g,'')
    .replace(/\[!\[Drawing\]\(assets\/[\da-f-]+\.excalidraw\.png\)\]\(assets\/[\da-f-]+\.excalidraw\)/g,'[Drawing]')
    .trim().slice(0,100)
}

export function Documents({ targetsVisible, showTargets, slots, openInbox, visible, hasProjects, delegate, planner, tasks, openTask, showDocuments, source, clearSource }: {
  targetsVisible:boolean; showTargets():void
  slots: ToolSlots; openInbox(): void
  visible: boolean; hasProjects: boolean; delegate(objective: string, item: ItemSource): void
  source?: ItemSource; clearSource(): void
  planner?: PlannerPage; tasks: Task[]; openTask(task: Task): void; showDocuments(): void
}) {
  const [targetId,setTargetId] = useState<string>()
  function openTarget(id:string) { setTargetId(id); showTargets() }
  async function saveTarget(id:string,revision:string|null,edit:TargetWrite['edit']) {
    if (!library) throw new Error('Library unavailable.')
    const root = library.root
    const saved = await window.meshwork.saveTarget({root,id,revision,edit})
    setLibrary(prev=>prev?.root===root?{...prev,targets:[saved,...(prev.targets??[]).filter(t=>t.id!==id)]}:prev)
    return saved
  }
  const [drawing,setDrawing] = useState<Board>()
  const insertionPoint = useRef<number | undefined>(undefined)
  const importer = useRef<HTMLInputElement>(null)
  const [quick,setQuick] = useState('')
  const [draft,setDraft] = useState('')
  const [library, setLibrary] = useState<Library>()
  const [note, setNote] = useState<Note>()
  const [linkNote,setLinkNote] = useState<Note>()
  const menu = useRef<HTMLDivElement>(null)
  const [menuNote,setMenuNote] = useState<Note>()
  const [pins,setPins] = useState(new Set<string>())
  const menuPinned = !!menuNote && pins.has(menuNote.path)
  const [pinError,setPinError] = useState('')
  function savePins(next:Set<string>) {
    if (!library) return
    setPins(next)
    try { storePins(library.root,next); setPinError('') }
    catch { setPinError('Could not save pinned notes on this device.') }
  }
  const [body, setBody] = useState('')
  const [search, setSearch] = useState('')
  const [openOnly, setOpenOnly] = useState(false)
  const [scope, setScope] = useState('')
  const [preview, setPreview] = useState(false)
  const [creating, setCreating] = useState<'new' | 'copy' | 'drawing'>()
  const [destination,setDestination] = useState('')
  const [operation,setOperation] = useState<'create'|'rename'|'remove'|'move'>()
  const folders = useMemo(() => libraryFolders(library),[library])
  const activeFolder = isTag(scope) ? '' : scope
  const virtualCalendar = activeFolder === 'Calendar/' && !library?.folders.includes('Calendar') &&
    library?.notes.some(n => n.path.startsWith('Meetings/') && noteFolder(n.path) === 'Calendar/') &&
    !library?.notes.some(n => n.path.startsWith('Calendar/'))
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const dirty = !!note && body !== note.body
  const locked = dirty || saving || busy || !!drawing
  const items = useMemo(() => actions(body), [body])
  const index = useMemo(() => (library?.notes ?? []).map(n => ({
    note: n, text: (noteLabel(n) + '\n' + n.body).toLowerCase(), tags: tags(n.body), pending: actions(n.body).filter(i => !i.done),
  })), [library])
  const filtered = index.filter(n => (!openOnly || n.pending.length > 0) && (!scope || (isTag(scope) ? n.tags.includes(scope) : noteFolder(n.note.path).startsWith(scope)))
    && n.text.includes(search.trim().toLowerCase()))

  const {pinned,rest} = folderPins(filtered,pins,scope)
  const results = [...pinned,...rest]
  function firstNote(scope:string) {
    return index.find(n=>pins.has(n.note.path) && noteFolder(n.note.path)===scope)?.note ??
      index.find(n=>isTag(scope)?n.tags.includes(scope):noteFolder(n.note.path).startsWith(scope))?.note
  }

  const listedBoards = useMemo(() => (library?.boards ?? []).filter(b =>
    !embeddedPath.test(b.path) || !!search.trim() || scope.endsWith('assets/')), [library,search,scope])
  const boards = listedBoards.filter(b => !openOnly && b.path.startsWith(scope)
    && b.path.toLowerCase().includes(search.trim().toLowerCase()))

  function indexDrawing(board: Board) {
    const {path,modified} = board
    setLibrary(prev => prev && ({...prev,boards:[{path,modified},...prev.boards.filter(b => b.path !== path)]}))
  }

  async function openDrawing(path:string) {
    if (!library || busy) return
    setBusy(true)
    try {
      setDrawing(await window.meshwork.loadBoard({root:library.root,path}))
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function newDrawing(path:string, file?:File, insert = false) {
    if (!library) return
    setBusy(true)
    try {
      if (file && file.size > maxBoardBytes) throw new Error('Drawing exceeds 32 MiB.')
      const content = file ? await file.text() : emptyBoard
      checkBoard(content)
      const preview = insert ? document.createElement('canvas').toDataURL().split(',')[1] : undefined
      const board = await window.meshwork.saveBoard({root:library.root,path,body:content,revision:null,preview})
      setError('')
      indexDrawing(board)
      if (insert && note) {
        const offset = editor.current ? insertionPoint.current ?? body.length : body.length
        insertionPoint.current = undefined
        setBody(body.slice(0,offset)+boardLink(path.slice(folder(note.path).length))+body.slice(offset))
        setPreview(true)
      } else {
        setScope(''); setSearch(''); setOpenOnly(false)
      }
      setCreating(undefined)
      setDrawing(board)
    } finally { setBusy(false) }
  }

  function select(next?: Note) {
    insertionPoint.current = undefined
    setNote(next)
    setBody(next?.body ?? '')
    setPreview(false)
    setError('')
  }

  function showNoteMenu(n:Note,source:HTMLElement,point?:{x:number;y:number}) {
    const popup = menu.current
    if (!popup || locked) return
    if (popup.matches(':popover-open')) {
      popup.hidePopover()
      if (!point && menuNote===n) return
    }
    setMenuNote(n)
    const rect=source.getBoundingClientRect()
    popup.showPopover({source})
    const x=point?.x ?? rect.right-popup.offsetWidth
    const y=point?.y ?? rect.bottom+4
    popup.style.left=Math.max(8,Math.min(x,window.innerWidth-popup.offsetWidth-8))+'px'
    popup.style.top=Math.max(8,y+popup.offsetHeight+8>window.innerHeight ?
      (point?.y ?? rect.top)-popup.offsetHeight-4 : y)+'px'
    popup.querySelector('button')?.focus({preventScroll:true})
  }

  function noteAction(action:'pin'|'link'|'move'|'copy'|'trash') {
    menu.current?.hidePopover()
    const n=menuNote
    if (!n || locked || !library?.notes.includes(n)) return
    if (action==='pin') {
      const next=new Set(pins)
      if (next.has(n.path)) next.delete(n.path)
      else next.add(n.path)
      savePins(next)
      return
    }
    if (action==='link') return setLinkNote(n)
    if (action==='trash') return void remove(n)
    if (n!==note) select(n)
    setDestination(noteFolder(n.path))
    if (action==='move') setOperation('move')
    else { setName(noteTitle(n)+' copy'); setCreating('copy') }
  }

  async function organize(name = '') {
    if (!library || !operation || locked) return
    const root = library.root
    const path = activeFolder.slice(0,-1)
    let nextScope = activeFolder
    let nextPath = note?.path
    setBusy(true)
    try {
      let next:Library
      if (operation === 'move') {
        if (!note) return
        next = await window.meshwork.changeLibrary({kind:'move',root,path:note.path,revision:note.revision,folder:destination.slice(0,-1)})
        nextPath = destination+note.path.split('/').at(-1)
        nextScope = destination
        if (pins.has(note.path)) savePins(new Set([...pins].filter(p=>p!==note.path)))
      } else if (operation === 'create') {
        next = await window.meshwork.changeLibrary({kind:'create',root,path:activeFolder+name})
        nextScope = activeFolder+name+'/'
      } else if (operation === 'rename') {
        next = await window.meshwork.changeLibrary({kind:'rename',root,path,name})
        nextScope = folder(path)+name+'/'
        savePins(renamePins(pins,activeFolder,nextScope))
        if (nextPath?.startsWith(activeFolder)) nextPath = nextScope+nextPath.slice(activeFolder.length)
      } else {
        next = await window.meshwork.changeLibrary({kind:'remove',root,path})
        nextScope = folder(path)
      }
      setLibrary(next)
      setScope(nextScope)
      setOpenOnly(false)
      setSearch('')
      select(next.notes.find(n => n.path === nextPath && noteFolder(n.path).startsWith(nextScope)) ?? next.notes.find(n => noteFolder(n.path).startsWith(nextScope)))
      setOperation(undefined)
    } finally { setBusy(false) }
  }

  async function refresh(choose:boolean|'cloud' = false) {
    setBusy(true)
    try {
      const next = await (choose === 'cloud' ? window.meshwork.useCloudLibrary() : choose ? window.meshwork.chooseLibrary() : window.meshwork.loadLibrary())
      if (!next) return
      setLibrary(next)
      if (next.root !== library?.root) { setPins(loadPins(next.root)); setPinError('') }
      if (!choose && activeFolder && !libraryFolders(next).includes(activeFolder)) setScope('')
      if (choose) { setTargetId(undefined); setQuick(''); setDraft(''); setSearch(''); setScope(''); setOpenOnly(false) }
      select(next.notes.find(n => !choose && n.path === note?.path) ?? next.notes[0])
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  useEffect(() => {
    if ((visible || planner || targetsVisible) && !locked && !creating) void refresh()
  }, [visible, !!planner, targetsVisible])

  useEffect(() => {
    if (!dirty && !saving && !busy) return
    function guard(event: BeforeUnloadEvent) {
      if (!window.confirm('A document operation is pending. Close and discard unsaved changes?')) {
        event.preventDefault()
        event.returnValue = false
      }
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, saving, busy])

  function update(saved: Note) {
    setNote(saved)
    setLibrary(prev => prev && ({ ...prev, notes: [saved, ...prev.notes.filter(n => n.path !== saved.path)] }))
    setError('')
  }

  async function save() {
    if (!library || !note || !dirty || saving || busy || creating) return
    setSaving(true)
    try {
      update(await window.meshwork.saveNote({ root: library.root, path: note.path, revision: note.revision, body }))
    } catch (e) { setError(errorMessage(e)) }
    finally { setSaving(false) }
  }

  useEffect(() => {
    if (!dirty || error || saving || busy || creating) return
    const timer = setTimeout(() => void save(), 650)
    return () => clearTimeout(timer)
  }, [body, dirty, error, saving, busy, creating])

  async function remove(target = note) {
    if (!library || !target || locked) return
    setBusy(true)
    try {
      const removed = await window.meshwork.trashNote({ root: library.root, path: target.path, revision: target.revision })
      if (!removed) return
      if (pins.has(target.path)) savePins(new Set([...pins].filter(p=>p!==target.path)))
      const notes = library.notes.filter(n => n.path !== target.path)
      const position = results.findIndex(r => r.note.path === target.path)
      const next = results[position+1] ?? results[position-1]
      setLibrary({ ...library, notes })
      if (note?.path !== target.path) return
      if (!next) { setOpenOnly(false); setSearch(''); setScope('') }
      select(next?.note ?? notes[0])
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function create(path: string, content: string) {
    if (!library) return
    setBusy(true)
    try {
      const saved = await window.meshwork.saveNote({ root: library.root, path, revision: null, body: content })
      update(saved)
      insertionPoint.current = undefined
      setBody(saved.body)
      setCreating(undefined)
      setOpenOnly(false)
      setSearch('')
      setScope(noteFolder(saved.path))
      setPreview(false)
    } finally { setBusy(false) }
  }

  function today() {
    const day = dayKey()
    const path = 'Daily/' + day + '.md'
    const existing = library?.notes.find(n => n.path === path)
    if (existing) { setOpenOnly(false); setScope(''); setSearch(''); select(existing) }
    else void create(path, '# ' + day + '\n\n## Plan\n\n- [ ] \n\n## Notes\n\n').catch(e => setError(errorMessage(e)))
  }

  function addItem() {
    const value = body + (body.endsWith('\n') ? '' : '\n') + '- [ ] '
    setBody(value)
    setPreview(false)
    requestAnimationFrame(() => {
      editor.current?.focus()
      editor.current?.setSelectionRange(value.length, value.length)
    })
  }

  async function write(path: string, revision: string | null, content: string) {
    if (!library || locked) throw new Error('Finish saving your document first.')
    setBusy(true)
    try {
      const saved = await window.meshwork.saveNote({ root: library.root, path, revision, body: content })
      update(saved)
      insertionPoint.current = undefined
      setBody(saved.body)
      return saved
    } catch (e) {
      setError(errorMessage(e))
      throw e
    } finally { setBusy(false) }
  }

  async function send(source: Note, item: Action) {
    if (!library || locked) return
    const id = item.schedule?.id ?? crypto.randomUUID()
    if (!item.schedule) await write(source.path,source.revision,reschedule(source.body,item,{id}))
    else if (library.notes.flatMap(n => actions(n.body)).filter(i => i.schedule?.id === id).length > 1) {
      throw new Error('Duplicate action ID. Remove the copied metadata from the duplicate line first.')
    }
    delegate(item.text, { id, text: item.text, root: library.root, path: source.path })
  }

  function openNote(target?: Note, scope = '') {
    if (!locked && (target || scope)) { setOpenOnly(false); setScope(scope); setSearch(''); select(scope ? firstNote(scope) : target) }
    showDocuments()
  }

  function noteRow({note:n,pending}: (typeof index)[number]) {
    return <div className="note-row" key={n.path} onContextMenu={event=>{
      event.preventDefault()
      showNoteMenu(n,event.currentTarget,{x:event.clientX,y:event.clientY})
    }}>
      <button disabled={locked} className={n.path === note?.path ? 'current' : ''} onClick={() => select(n)}>
        <b>{pins.has(n.path) && <Pin size={13} className="note-pin" aria-label="Pinned in folder"/>}{noteTitle(n)}</b><span>{noteFolder(n.path)} {new Date(n.modified).toLocaleDateString()}</span>
        <span>{openOnly ? pending.map(i => i.text).join(" · ") : noteSummary(n.body)}</span>
      </button>
      <button className="icon-button note-actions" title="Note actions" aria-label={'Note actions for '+noteTitle(n)}
        disabled={locked} popoverTarget="note-actions" onClick={event=>{
          event.preventDefault()
          showNoteMenu(n,event.currentTarget)
        }}><Ellipsis size={18}/></button>
    </div>
  }

  return <>
    {slots.librarySettings && createPortal(<>
      {library && <p title={library.root}>{library.root.replace(/^.*\/com~apple~CloudDocs(?=\/|$)/,'iCloud Drive')}</p>}
      <div className="actions">
        <button type="button" className="button secondary" disabled={locked} onClick={() => void refresh(true)}><FolderOpen size={15}/>Choose library</button>
        {window.meshwork.platform === 'darwin' && !library?.root.endsWith('/com~apple~CloudDocs/Meshwork') &&
          <button type="button" className="button secondary" disabled={locked} onClick={() => void refresh('cloud')}>Use iCloud Drive / Meshwork</button>}
      </div>
      <small className="muted">{dirty || saving ? 'Finish saving your note before switching libraries.' : 'Switching libraries takes effect immediately. Existing files stay in place.'}</small>
      {error && <p role="alert" className="form-error">{error}</p>}
    </>,slots.librarySettings)}
    <LibraryTools folders={folders} slots={slots} entries={index} tasks={tasks} locked={locked || !library} open={openNote} openTask={openTask}
      create={() => { showDocuments(); setDestination(activeFolder); setName(''); setCreating('new') }}/>
    {targetsVisible && (library ? <Targets key={library.root} library={library} id={targetId} select={setTargetId}
      locked={locked} save={saveTarget} error={error} refresh={()=>void refresh()} openNote={openNote}/> :
      <div className="content-page">{error || 'Opening library…'}<button className="button secondary" disabled={busy} onClick={()=>void refresh()}>Refresh</button></div>)}
    {planner ? <Planner openTarget={openTarget} quick={quick} setQuick={setQuick} openInbox={openInbox} page={planner} source={source} clearSource={clearSource} draft={draft} setDraft={setDraft} library={library} locked={locked} error={error}
    refresh={() => void refresh()} write={write} tasks={tasks} openTask={openTask}
    delegate={hasProjects ? send : undefined} openNote={openNote}/> : visible && <div className="task-layout docs">
    <section className="docs-index">
      <div className="docs-toolbar">
        <button className="button primary" aria-label="New note" title="New note" disabled={!library || locked} onClick={() => {
          setDestination(activeFolder); setName(''); setCreating('new')
        }}><Plus size={16}/><b>New note</b><b>Note</b></button>
        <button className="button secondary" aria-label="New drawing" title="New drawing" disabled={!library || locked} onClick={() => {
          setName(isTag(scope) ? '' : scope); setCreating('drawing')
        }}><PencilRuler size={15}/>Drawing</button>
        <button className="icon-button" popoverTarget="document-actions" title="More actions" aria-label="More document actions" disabled={locked}><Ellipsis size={18}/></button>
        <div className="task-row-menu docs-menu" id="document-actions" popover="auto" onClick={e => e.currentTarget.hidePopover()}>
          <button disabled={!library || locked} onClick={today}><CalendarDays size={16}/>Daily note</button>
          <button disabled={!library || locked} onClick={() => importer.current?.click()}><Upload size={16}/>Import drawing</button>
          <button disabled={locked} onClick={() => void refresh()}><RefreshCw size={16}/>Refresh from disk</button>
        </div>
        <input type="file" hidden ref={importer} accept=".excalidraw,.json" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void newDrawing((isTag(scope) ? '' : scope)+file.name.replace(/\.(excalidraw|json)$/i,'')+'.excalidraw',file).catch(e => setError(errorMessage(e)))
        }}/>
      </div>
      <input type="search" placeholder="Search titles and text" aria-label="Search documents" value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="folder-filter">
      <select value={scope} aria-label="Folder or tag" disabled={locked} onChange={e => {
        const next = e.target.value
        setScope(next)
        setSearch('')
        setOpenOnly(false)
        select(firstNote(next))
      }}>
        <option value="">All documents ({index.length + listedBoards.length})</option>
        <optgroup label="Folders">{folders.map(f => <option key={f}>{f}</option>)}</optgroup>
        <optgroup label="Tags">{[...new Set(index.flatMap(n => n.tags))].sort().map(t => <option key={t}>{t}</option>)}</optgroup>
      </select>
      <button className="icon-button" title="New folder" aria-label="New folder" disabled={!library || locked} onClick={() => setOperation('create')}><FolderPlus size={17}/></button>
      {activeFolder && !virtualCalendar && <>
        <button className="icon-button" title="Rename folder" aria-label="Rename folder" disabled={locked} onClick={() => setOperation('rename')}><FolderPen size={16}/></button>
        <button className="icon-button" title="Delete empty folder" aria-label="Delete empty folder" disabled={locked} onClick={() => setOperation('remove')}><Trash2 size={15}/></button>
      </>}
      </div>
      {activeFolder && !virtualCalendar && <Backlinks resource={{kind:'folder',path:activeFolder.slice(0,-1)}}
        targets={library?.targets??[]} save={saveTarget} open={openTarget} locked={locked}/>}
      <div className="segment docs-filter">
        <button className={!openOnly ? 'selected' : ''} onClick={() => setOpenOnly(false)}>All</button>
        <button className={openOnly ? 'selected' : ''} onClick={() => setOpenOnly(true)}>Open items · {index.reduce((count,n) => count+n.pending.length,0)}</button>
      </div>
      <div className="docs-results" onScroll={()=>menu.current?.hidePopover()}>
        {pinned.map(noteRow)}
        {boards.map(board => <button key={board.path} disabled={locked} title={board.path} onClick={() => void openDrawing(board.path)}>
          <b><PencilRuler size={14}/> {embeddedPath.test(board.path) ? 'Embedded drawing · '+board.path.split('/').at(-1)?.slice(0,8) : board.path.slice(folder(board.path).length).replace(/\.excalidraw$/i,'')}</b>
          <span>{folder(board.path)} Drawing · {new Date(board.modified).toLocaleDateString()}</span>
        </button>)}
        {rest.map(noteRow)}
        {!busy && !results.length && !boards.length && <p className="muted">{index.length ? 'No matching notes.' : 'No notes yet.'}</p>}
      </div>
      <div ref={menu} className="task-row-menu docs-menu" id="note-actions" popover="auto">
        <button onClick={()=>noteAction('pin')}>{menuPinned?<><PinOff size={16}/>Unpin from folder</>:<><Pin size={16}/>Pin in folder</>}</button>
        <button onClick={()=>noteAction('link')}><Target size={16}/>Link to target</button>
        <button onClick={()=>noteAction('move')}><FolderInput size={16}/>Move note</button>
        <button onClick={()=>noteAction('copy')}><Copy size={16}/>Save a copy</button>
        <button onClick={()=>noteAction('trash')} className="task-menu-delete"><Trash2 size={16}/>Move to Trash</button>
      </div>
      {pinError && <p role="alert">{pinError}</p>}
      {linkNote && <LinkTargetDialog resource={{kind:'note',path:linkNote.path}} targets={library?.targets??[]} save={saveTarget} close={()=>setLinkNote(undefined)}/>}
      {!!library?.skipped.length && <details><summary>{library.skipped.length} unavailable or over limit</summary>{library.skipped.join(', ')}</details>}
    </section>
    <section className="docs-pane">
      {error && <div role="alert" className="docs-warning">{error}
        {dirty && <div className="actions">
          <button className="button secondary" disabled={saving || busy} onClick={() => { setDestination(noteFolder(note!.path)); setName(noteTitle(note!)+' copy'); setCreating('copy') }}>Save a copy</button>
          <button className="button secondary" disabled={saving || busy} onClick={() => {
            if (window.confirm('Discard your changes and read from disk?')) void refresh()
          }}>Discard & reload</button>
        </div>}
      </div>}
      {note ? <>
        <Backlinks resource={{kind:'note',path:note.path}} targets={library?.targets??[]} save={saveTarget} open={openTarget} locked={locked}/>
        <div className="docs-head">
          <div><button className="note-folder" title="Move note" aria-label="Move note" disabled={locked}
              onClick={() => { setDestination(noteFolder(note.path)); setOperation('move') }}>
              {noteFolder(note.path) || 'Library root'} <ChevronDown size={13}/>
            </button>
            {isCalendarNote(note.path) && !preview ?
              <input className="calendar-title" aria-label="Note title" placeholder="Untitled" readOnly={busy}
                value={calendarTitle(body)} onChange={e => { insertionPoint.current = undefined; setBody(setCalendarTitle(body,e.target.value)) }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) editor.current?.focus()
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save() }
                }}/> : <h2>{noteTitle({path:note.path,body})}</h2>}
          </div>
          <div className="segment">{['Edit','Preview'].map((label,i) => <button key={label} className={preview === !!i ? 'selected' : ''} onClick={() => setPreview(!!i)}>{label}</button>)}</div>
        </div>
        <div className="actions">
          <button className="button secondary" disabled={busy || saving || (dirty && !!error)} onClick={() => void newDrawing(folder(note.path)+'assets/'+crypto.randomUUID()+'.excalidraw',undefined,true).catch(e => setError(errorMessage(e)))}><PencilRuler size={15}/>Insert drawing</button>
          <button className="button secondary" disabled={busy} onClick={addItem}><ListChecks size={16}/>Action item</button>
          <button className="button secondary" disabled={!dirty || saving || busy} onClick={() => void save()}>Save</button>
          <small role="status">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved locally'}</small>
          <button className="button secondary docs-delete" disabled={locked} title="Move note to Trash" onClick={() => void remove()}>
            <Trash2 size={15}/>Delete note
          </button>
        </div>
        {preview ? <article className="docs-preview"><Suspense fallback="Loading preview…"><MarkdownPreview body={body} root={library!.root} path={note.path} boards={library!.boards} open={openDrawing}/></Suspense></article> :
          <textarea ref={editor} aria-label="Markdown" value={body} readOnly={busy} placeholder="Write Markdown… Use #tags to organize notes." onSelect={e => { insertionPoint.current = e.currentTarget.selectionStart }} onChange={e => setBody(e.target.value)} onKeyDown={e => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save() }
          }}/>}
        {items.length > 0 && <div className="docs-items">
          <h3>Action items · {items.filter(i => i.done).length}/{items.length}</h3>
          {items.map(item => <div key={item.index}>
            <label><input type="checkbox" disabled={busy} checked={item.done} onChange={() => setBody(toggleAction(body,item))}/>{item.text}</label>
            {!item.done && <button className="button secondary" title={hasProjects ? 'Review this item before sending' : 'Create a project first'} disabled={!hasProjects || locked} onClick={() => void send(note,item).catch(e => setError(errorMessage(e)))}><Play size={13}/>New task</button>}
          </div>)}
          {!hasProjects && <small>Create a project to delegate an item.</small>}
        </div>}
      </> : <div className="empty-state"><span className="empty-icon"><BookOpen size={26}/></span><h1>{busy ? 'Opening library…' : 'Your document library'}</h1><p>Create a Markdown note or choose a folder with existing notes.</p></div>}
    </section>
    {drawing && library && <Drawing root={library.root} board={drawing} close={saved => { indexDrawing(saved); setDrawing(undefined) }}/>}
    {operation === 'move' && note ? <DialogForm title="Move note" action="Move" close={() => { if (!busy) setOperation(undefined) }}
      submitDisabled={destination === folder(note.path)} submit={() => organize()}>
      <p>{noteTitle(note)}</p>
      {folder(note.path) !== noteFolder(note.path) && <small>Stored in {folder(note.path)} on disk. Choose Calendar to move the original file there.</small>}
      <FolderPicker folders={folders} value={destination} change={setDestination}/>
    </DialogForm> : operation && operation !== 'move' && <FolderDialog mode={operation} folder={activeFolder} close={() => { if (!busy) setOperation(undefined) }} save={organize}/>}
    {creating === 'drawing' ? <DialogForm title="New drawing" action="Create" close={() => { if (!busy) setCreating(undefined) }}
      submit={() => newDrawing(name.trim().replace(/\.excalidraw$/i,'')+'.excalidraw')}>
      <label>Drawing name or folder/name<input autoFocus required value={name} onChange={e => setName(e.target.value)} placeholder="Design/Process flow"/></label>
      <small>Saved as an editable .excalidraw file in this library.</small>
    </DialogForm> : creating && <DialogForm title={creating === 'copy' ? 'Save a copy' : 'New note'} action="Create" close={() => { if (!busy) setCreating(undefined) }} submit={async () => {
      const path = destination+name.trim().replace(/\.md$/i,'') + '.md'
      await create(path, creating === 'copy' ? body : '# ' + title(path) + '\n\n' + (isTag(scope) ? scope+'\n\n' : ''))
    }}>
      <FolderPicker folders={folders} value={destination} change={setDestination}/>
      <label>Note name<input autoFocus required value={name} onChange={e => setName(e.target.value)} placeholder="Weekly review"/></label>
      <small>Folders are created automatically. Files use the .md extension.</small>
    </DialogForm>}
  </div>}
  </>
}
