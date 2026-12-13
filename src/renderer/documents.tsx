import { Drawing } from './drawing.tsx'
import { boardLink, checkBoard, embeddedPath, emptyBoard, maxBoardBytes, type Board } from '../shared/boards.ts'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Ellipsis, PencilRuler, Upload, CalendarDays, FolderOpen, ListChecks, Plus, RefreshCw, Play, Trash2 } from 'lucide-react'
import { actions, toggleAction, type Library, type Note } from '../shared/library.ts'
import { dayKey, reschedule, type Action, type ItemSource, type PlannerPage } from '../shared/planner.ts'
import type { Task } from '../shared/workflow.ts'
import { LibraryTools, type ToolSlots } from './library-tools.tsx'
import { Planner } from './planner.tsx'
import { DialogForm, errorMessage } from './forms.tsx'
import './documents.css'

const MarkdownPreview = lazy(() => import('./markdown-preview.tsx'))
const folder = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
const title = (path: string) => path.slice(folder(path).length, -3)
const tags = (body: string) => Array.from(body.matchAll(/(?:^|\s)(#[\p{L}\p{N}_-]+)/gu), m => m[1])

function noteSummary(body: string) {
  return body.replace(/^# .*\n/, '').replace(/ <!--mw:.*?-->/g,'')
    .replace(/\[!\[Drawing\]\(assets\/[\da-f-]+\.excalidraw\.png\)\]\(assets\/[\da-f-]+\.excalidraw\)/g,'[Drawing]')
    .trim().slice(0,100)
}

export function Documents({ slots, openInbox, visible, hasProjects, delegate, planner, tasks, openTask, showDocuments, source, clearSource }: {
  slots: ToolSlots; openInbox(): void
  visible: boolean; hasProjects: boolean; delegate(objective: string, item: ItemSource): void
  source?: ItemSource; clearSource(): void
  planner?: PlannerPage; tasks: Task[]; openTask(task: Task): void; showDocuments(): void
}) {
  const [drawing,setDrawing] = useState<Board>()
  const insertionPoint = useRef<number | undefined>(undefined)
  const importer = useRef<HTMLInputElement>(null)
  const [quick,setQuick] = useState('')
  const [draft,setDraft] = useState('')
  const [library, setLibrary] = useState<Library>()
  const [note, setNote] = useState<Note>()
  const [body, setBody] = useState('')
  const [search, setSearch] = useState('')
  const [openOnly, setOpenOnly] = useState(false)
  const [scope, setScope] = useState('')
  const [preview, setPreview] = useState(false)
  const [creating, setCreating] = useState<'new' | 'copy' | 'drawing'>()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const dirty = !!note && body !== note.body
  const locked = dirty || saving || busy || !!drawing
  const items = useMemo(() => actions(body), [body])
  const index = useMemo(() => (library?.notes ?? []).map(n => ({
    note: n, text: (n.path + '\n' + n.body).toLowerCase(), tags: tags(n.body), pending: actions(n.body).filter(i => !i.done),
  })), [library])
  const results = index.filter(n => (!openOnly || n.pending.length > 0) && (!scope || (scope.startsWith('#') ? n.tags.includes(scope) : n.note.path.startsWith(scope)))
    && n.text.includes(search.trim().toLowerCase()))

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

  async function refresh(choose = false) {
    setBusy(true)
    try {
      const next = await (choose ? window.meshwork.chooseLibrary() : window.meshwork.loadLibrary())
      if (!next) return
      setLibrary(next)
      if (choose) { setQuick(''); setDraft(''); setSearch(''); setScope(''); setOpenOnly(false) }
      select(next.notes.find(n => !choose && n.path === note?.path) ?? next.notes[0])
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  useEffect(() => {
    if ((visible || planner) && !locked && !creating) void refresh()
  }, [visible, !!planner])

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

  async function remove() {
    if (!library || !note || locked) return
    setBusy(true)
    try {
      const removed = await window.meshwork.trashNote({ root: library.root, path: note.path, revision: note.revision })
      if (!removed) return
      const notes = library.notes.filter(n => n.path !== note.path)
      const position = results.findIndex(r => r.note.path === note.path)
      const next = results[position+1] ?? results[position-1]
      setLibrary({ ...library, notes })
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
      setScope('')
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
    if (target && !locked) { setOpenOnly(false); setScope(scope); setSearch(''); select(target) }
    showDocuments()
  }

  return <>
    <LibraryTools slots={slots} entries={index} tasks={tasks} locked={locked || !library} open={openNote} openTask={openTask}
      create={() => { showDocuments(); setName(''); setCreating('new') }}/>
    {planner ? <Planner quick={quick} setQuick={setQuick} openInbox={openInbox} page={planner} source={source} clearSource={clearSource} draft={draft} setDraft={setDraft} library={library} locked={locked} error={error}
    refresh={() => void refresh()} write={write} tasks={tasks} openTask={openTask}
    delegate={hasProjects ? send : undefined} openNote={openNote}/> : visible && <div className="task-layout docs">
    <section className="docs-index">
      <div className="docs-toolbar">
        <button className="button primary" aria-label="New note" title="New note" disabled={!library || locked} onClick={() => {
          setName(scope.startsWith('#') ? '' : scope); setCreating('new')
        }}><Plus size={16}/><b>New note</b><b>Note</b></button>
        <button className="button secondary" aria-label="New drawing" title="New drawing" disabled={!library || locked} onClick={() => {
          setName(scope.startsWith('#') ? '' : scope); setCreating('drawing')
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
          if (file) void newDrawing((scope.startsWith('#') ? '' : scope)+file.name.replace(/\.(excalidraw|json)$/i,'')+'.excalidraw',file).catch(e => setError(errorMessage(e)))
        }}/>
      </div>
      <input type="search" placeholder="Search titles and text" aria-label="Search documents" value={search} onChange={e => setSearch(e.target.value)}/>
      <select value={scope} aria-label="Folder or tag" onChange={e => setScope(e.target.value)}>
        <option value="">All documents ({index.length + listedBoards.length})</option>
        <optgroup label="Folders">{[...new Set(index.map(n => folder(n.note.path)).concat(library?.boards.map(b => folder(b.path)) ?? []).flatMap(path => path ? [path,path.split('/')[0]+'/'] : []))].sort().map(f => <option key={f}>{f}</option>)}</optgroup>
        <optgroup label="Tags">{[...new Set(index.flatMap(n => n.tags))].sort().map(t => <option key={t}>{t}</option>)}</optgroup>
      </select>
      <div className="segment docs-filter">
        <button className={!openOnly ? 'selected' : ''} onClick={() => setOpenOnly(false)}>All</button>
        <button className={openOnly ? 'selected' : ''} onClick={() => setOpenOnly(true)}>Open items · {index.reduce((count,n) => count+n.pending.length,0)}</button>
      </div>
      <div className="docs-results">
        {boards.map(board => <button key={board.path} disabled={locked} title={board.path} onClick={() => void openDrawing(board.path)}>
          <b><PencilRuler size={14}/> {embeddedPath.test(board.path) ? 'Embedded drawing · '+board.path.split('/').at(-1)?.slice(0,8) : board.path.slice(folder(board.path).length).replace(/\.excalidraw$/i,'')}</b>
          <span>{folder(board.path)} Drawing · {new Date(board.modified).toLocaleDateString()}</span>
        </button>)}
        {results.map(({note:n, pending}) => <button disabled={locked} className={n.path === note?.path ? 'current' : ''} key={n.path} onClick={() => select(n)}>
          <b>{title(n.path)}</b><span>{folder(n.path)} {new Date(n.modified).toLocaleDateString()}</span>
          <span>{openOnly ? pending.map(i => i.text).join(" · ") : noteSummary(n.body)}</span>
        </button>)}
        {!busy && !results.length && !boards.length && <p className="muted">{index.length ? 'No matching notes.' : 'No notes yet.'}</p>}
      </div>
      {!!library?.skipped.length && <details><summary>{library.skipped.length} unavailable or over limit</summary>{library.skipped.join(', ')}</details>}
      <div className="docs-location">
        <button className="button secondary" disabled={locked} onClick={() => void refresh(true)}><FolderOpen size={15}/>Choose library</button>
        <small title={library?.root}>{library?.root}</small>
        <span>Choose a dedicated folder in iCloud Drive to sync. Switching folders leaves existing files in place.</span>
      </div>
    </section>
    <section className="docs-pane">
      {error && <div role="alert" className="docs-warning">{error}
        {dirty && <div className="actions">
          <button className="button secondary" disabled={saving || busy} onClick={() => { setName(note!.path.slice(0,-3)+' copy'); setCreating('copy') }}>Save a copy</button>
          <button className="button secondary" disabled={saving || busy} onClick={() => {
            if (window.confirm('Discard your changes and read from disk?')) void refresh()
          }}>Discard & reload</button>
        </div>}
      </div>}
      {note ? <>
        <div className="docs-head">
          <div><small>{folder(note.path) || 'Markdown'}</small><h2>{title(note.path)}</h2></div>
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
    {creating === 'drawing' ? <DialogForm title="New drawing" action="Create" close={() => { if (!busy) setCreating(undefined) }}
      submit={() => newDrawing(name.trim().replace(/\.excalidraw$/i,'')+'.excalidraw')}>
      <label>Drawing name or folder/name<input autoFocus required value={name} onChange={e => setName(e.target.value)} placeholder="Design/Process flow"/></label>
      <small>Saved as an editable .excalidraw file in this library.</small>
    </DialogForm> : creating && <DialogForm title={creating === 'copy' ? 'Save a copy' : 'New note'} action="Create" close={() => { if (!busy) setCreating(undefined) }} submit={async () => {
      const path = name.trim().replace(/\.md$/i,'') + '.md'
      await create(path, creating === 'copy' ? body : '# ' + title(path) + '\n\n' + (scope.startsWith('#') ? scope+'\n\n' : ''))
    }}>
      <label>Note name or folder/name<input autoFocus required value={name} onChange={e => setName(e.target.value)} placeholder="Meetings/Weekly review"/></label>
      <small>Folders are created automatically. Files use the .md extension.</small>
    </DialogForm>}
  </div>}
  </>
}
