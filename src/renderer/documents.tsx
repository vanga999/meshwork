import { FavoriteButton, NoteDecoration, NoteShortcuts, SidebarLimits } from './note-shortcuts.tsx'
import { defaults, loadPreferences, mergeShortcuts, preferenceKey, relocate, type Preferences } from './note-preferences.ts'
import type { TaskCalendar } from '../shared/personal-profile.ts'
import { relocateImages } from '../shared/note-image.ts'
import { ShareNoteDialog } from './chat.tsx'
import { useText } from './language.ts'
import { Backlinks, LinkTargetDialog, Targets } from './targets.tsx'
import type { SubtargetTrash, TargetWrite } from '../shared/targets.ts'
import { createPortal, flushSync } from 'react-dom'
import { FolderDialog, FolderPicker } from './folders.tsx'
import { Drawing, exportDrawingPdf } from './drawing.tsx'
import { boardLink, checkBoard, embeddedPath, emptyBoard, maxBoardBytes, nextBoardPath, type BoardInfo, type Board } from '../shared/boards.ts'
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ListChecks, ArrowUpRight, ListTree, PanelBottomClose, PanelBottomOpen, FileDown, Maximize2, Minimize2, Forward, Pin, PinOff, Copy, Target, FolderInput, FolderPlus, FolderPen, ChevronDown, BookOpen, Ellipsis, PencilRuler, Upload, CalendarDays, FolderOpen, Plus, RefreshCw, Play, Trash2 } from 'lucide-react'
import { taskDocumentId, taskDocument, documentTask, isStandalone, plannerSources, withSavedSource, libraryFolders, editableTitle, noteBody, noteEdit, noteTitle, noteFolder, noteLabel, actions, toggleAction, type Library, type Note } from '../shared/library.ts'
import { dayKey, reschedule, type Action, type ItemSource, type PlannerPage } from '../shared/planner.ts'
import type { Bot, Task } from '../shared/workflow.ts'
import { LibraryTools, type ToolSlots } from './library-tools.tsx'
import { Planner } from './planner.tsx'
import { DialogForm, errorMessage } from './forms.tsx'
import { folderPins, loadPins, renamePins, storePins } from './note-pins.ts'
import { listText, noteSummary } from './note-summary.ts'
import { NoteTagBar } from './note-tag-bar.tsx'
import { tagCounts } from './note-tags.ts'
import './documents.css'

const actionItemsKey = 'meshwork.note-action-items'
const outlineKey = 'meshwork.note-outline'
const focusKey = 'meshwork.documents-focus'
const NoteEditor = lazy(() => import('./note-editor.tsx'))
const folder = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
const title = (path: string) => path.slice(folder(path).length, -3)
// Folder scopes always end in '/', which tag names cannot contain.
const isTag = (scope:string) => !!scope && !scope.endsWith('/')

const NoteExcerpt = memo(function NoteExcerpt({body}:{body:string}) {
  return <span>{noteSummary(body)}</span>
})

export function Documents({ taskCalendar, setLibraryRoot, bots, openChat, debugMode, targetsVisible, showTargets, slots, openInbox, visible, hasProjects, delegate, planner, tasks, openTask, showDocuments, source, clearSource }: {
  taskCalendar?:TaskCalendar; setLibraryRoot(root:string):void
  bots:Bot[]; openChat(id:string):void
  debugMode:boolean; targetsVisible:boolean; showTargets():void
  slots: ToolSlots; openInbox(source?:ItemSource): void
  visible: boolean; hasProjects: boolean; delegate(objective: string, item: ItemSource): void
  source?: ItemSource; clearSource(): void
  planner?: PlannerPage; tasks: Task[]; openTask(task: Task): void; showDocuments(): void
}) {
  const tr=useText()
  const [targetId,setTargetId] = useState<string>()
  function openTarget(id:string) { setTargetId(id); showTargets() }
  async function trashSubtarget(child:Pick<SubtargetTrash,'id'|'revision'|'parentId'>) {
    if (!library) throw new Error(tr("Library unavailable."))
    const root=library.root
    const removed=await window.meshwork.trashSubtarget({...child,root,language:tr.language})
    if (removed) setLibrary(prev=>prev?.root===root?{...prev,targets:(prev.targets??[]).filter(t=>t.id!==child.id)}:prev)
  }
  async function saveTarget(id:string,revision:string|null,edit:TargetWrite['edit']) {
    if (!library) throw new Error(tr("Library unavailable."))
    const root = library.root
    const saved = await window.meshwork.saveTarget({root,id,revision,edit})
    setLibrary(prev=>prev?.root===root?{...prev,targets:[saved,...(prev.targets??[]).filter(t=>t.id!==id)]}:prev)
    return saved
  }
  const [drawing,setDrawing] = useState<Board>()
  const importer = useRef<HTMLInputElement>(null)
  const [quick,setQuick] = useState('')
  const [draft,setDraft] = useState('')
  const [library, setLibrary] = useState<Library>()
  const [note, setNote] = useState<Note>()
  const [linkPath,setLinkPath] = useState<string>()
  const [boardSource,setBoardSource] = useState<Board>()
  const menu = useRef<HTMLDivElement>(null)
  const [menuItem,setMenuItem] = useState<Note | BoardInfo>()
  const menuBoard = menuItem && !('revision' in menuItem) ? menuItem : undefined
  const [local,setLocal] = useState(defaults)
  const [legacyPins,setLegacyPins] = useState(new Set<string>())
  const [preferenceError,setPreferenceError] = useState(false)
  const [sharingError,setSharingError] = useState(false)
  const [writingShortcuts,setWritingShortcuts] = useState(false)
  const shared=library?.shortcuts?.data
  const prefs=useMemo(()=>shared ? {...local,favorites:shared.favorites,icons:shared.icons} : local,[local,shared])
  const pins=useMemo(()=>shared ? new Set(shared.pins) : legacyPins,[shared,legacyPins])
  const menuPinned = !!menuItem && pins.has(menuItem.path)
  const hasLegacy=!!(local.favorites.length || Object.keys(local.icons).length || legacyPins.size)
  const shortcutWarning=library?.shortcutsUnavailable ? tr('Download or repair meshwork.shortcuts.json and refresh the library.')
    : sharingError ? tr('Could not save shortcuts. Refresh the library and retry.') : ''

  function saveLocal(value:Preferences,localPins=legacyPins) {
    if (!library) return
    setLocal(value)
    setLegacyPins(localPins)
    try {
      localStorage.setItem(preferenceKey(library.root),JSON.stringify(value))
      storePins(library.root,localPins)
      setPreferenceError(false)
    } catch { setPreferenceError(true) }
  }

  async function persistShortcuts(target:Library,value:Preferences,nextPins:Set<string>,importing=false) {
    if (!library || library.shortcutsUnavailable || target.shortcutsUnavailable || writingShortcuts) return target
    setWritingShortcuts(true)
    try {
      const data=mergeShortcuts(undefined,value,nextPins)
      const shortcuts=await window.meshwork.saveShortcuts({root:library.root,revision:target.shortcuts?.revision ?? null,data})
      if (hasLegacy && (!target.shortcuts || importing)) saveLocal({...local,icons:{},favorites:[]},new Set())
      setSharingError(false)
      return {...target,shortcuts}
    } catch {
      setSharingError(true)
      return target
    } finally { setWritingShortcuts(false) }
  }

  async function savePreferences(value:Preferences,nextPins=pins,importing=false) {
    if (!library) return
    const updated=await persistShortcuts(library,value,nextPins,importing)
    if (updated!==library) setLibrary(prev=>prev?.root===library.root ? {...prev,shortcuts:updated.shortcuts} : prev)
  }

  async function moveShortcuts(target:Library,from:string,to?:string) {
    const folder=from.endsWith('/')
    const affected=(path:string)=>folder ? path.startsWith(from) : path===from
    // A move or folder rename returns a fresh scan. Preserve edits made since opening the note.
    const latest=target.shortcuts?.data
    if (shared && !latest) { setSharingError(true); return target }
    const current=latest ? {...prefs,favorites:latest.favorites,icons:latest.icons} : prefs
    const currentPins=latest ? new Set(latest.pins) : pins
    if (![...current.favorites,...Object.keys(current.icons),...currentPins].some(affected)) return target
    const nextPins = to && (folder || noteFolder(from) === noteFolder(to))
      ? renamePins(currentPins,from,to)
      : new Set([...currentPins].filter(p=>p!==from))
    return persistShortcuts(target,relocate(current,from,to),nextPins)
  }
  const [tags,setTags] = useState<string[]>([])
  const [draftTitle,setDraftTitle] = useState<string>()
  const [body, setBody] = useState('')
  const [search, setSearch] = useState('')
  const [openOnly, setOpenOnly] = useState(false)
  const [scope, setScope] = useState('')
  const [creating, setCreating] = useState<'copy' | 'drawing'>()
  const [destination,setDestination] = useState('')
  const [operation,setOperation] = useState<'create'|'rename'|'remove'|'move'>()
  const defaultDrawing = creating === 'drawing'
    ? nextBoardPath(destination + tr("Drawing") + ' ' + dayKey(), library?.boards ?? []).slice(destination.length,-'.excalidraw'.length)
    : ''
  const folders = useMemo(() => libraryFolders(library),[library])
  const activeFolder = isTag(scope) ? '' : scope
  const virtualCalendar = activeFolder === 'Calendar/' && !library?.folders.includes('Calendar') &&
    library?.notes.some(n => n.path.startsWith('Meetings/') && noteFolder(n.path) === 'Calendar/') &&
    !library?.notes.some(n => n.path.startsWith('Calendar/'))
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sharing,setSharing] = useState(false)
  const [showItems,setShowItems] = useState(() => localStorage.getItem(actionItemsKey) !== 'false')
  useEffect(()=>{ localStorage.setItem(actionItemsKey,String(showItems)) },[showItems])
  const itemsToggleLabel = tr(showItems ? "Collapse action items" : "Expand action items")
  const [outline,setOutline] = useState(() => localStorage.getItem(outlineKey)==='true')
  useEffect(()=>{ localStorage.setItem(outlineKey,String(outline)) },[outline])
  const [focused,setFocused] = useState(() => localStorage.getItem(focusKey) === 'true')
  useEffect(() => {
    localStorage.setItem(focusKey,String(focused))
  }, [focused])
  useEffect(() => {
    if (!visible || drawing || creating || operation || linkPath) return
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key !== '\\'
        || event.isComposing || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (!event.repeat) setFocused(value => !value)
    }
    window.addEventListener('keydown',shortcut,true)
    return () => window.removeEventListener('keydown',shortcut,true)
  }, [visible,drawing,creating,operation,linkPath])
  const focusLabel = focused ? tr("Exit focus mode") : tr("Enter focus mode")
  const focusToggle = <button type="button" className="icon-button docs-focus-toggle"
    aria-label={focusLabel} aria-pressed={focused} title={focusLabel + (window.meshwork.platform === 'darwin' ? ' (⌘\\)' : ' (Ctrl+\\)')}
    onClick={() => setFocused(value => !value)}>
    {focused ? <Minimize2 size={18}/> : <Maximize2 size={18}/>}
  </button>
  const editor = useRef<import('@codemirror/view').EditorView>(null)
  const savedTitle = note ? editableTitle(note) : ''
  const currentTitle = draftTitle ?? savedTitle
  const dirty = !!note && (currentTitle !== savedTitle || body !== noteBody(note) || JSON.stringify(tags)!==JSON.stringify(note.tags??[]))
  const autosaving = (dirty || saving) && !error && !busy && !drawing && !creating
  const locked = dirty || saving || busy || writingShortcuts || !!drawing
  const origin = useMemo(()=>note && library ? documentTask(library,note.path) : undefined,[note,library])
  const items = useMemo(() => actions(body), [body])
  const index = useMemo(() => (library?.notes ?? []).map(n => ({
    note: n, text: (noteLabel(n,debugMode) + '\n' + (n.title??'') + '\n' + n.body + '\n' + (n.tags??[]).join(' ')).toLowerCase(), tags: n.tags??[], pending: actions(n.body).filter(i => !i.done),
  })), [library,debugMode])
  const standaloneBoards = useMemo(() => (library?.boards ?? []).filter(b=>!embeddedPath.test(b.path)),[library?.boards])
  const counts = useMemo(() => tagCounts([...index,...standaloneBoards.map(b=>({tags:b.tags??[]}))]), [index,standaloneBoards])
  useEffect(() => {
    if (isTag(scope) && !counts.some(([tag])=>tag===scope)) setScope('')
  }, [counts,scope])
  const filtered = index.filter(n => (!openOnly || n.pending.length > 0) && (!scope || (isTag(scope) ? n.tags.includes(scope) : noteFolder(n.note.path).startsWith(scope)))
    && n.text.includes(search.trim().toLowerCase()))

  function firstNote(scope:string) {
    return folderPins(index,pins,scope).pinned[0]?.note ??
      index.find(n=>isTag(scope)?n.tags.includes(scope):noteFolder(n.note.path).startsWith(scope))?.note
  }

  const listedBoards = useMemo(() => (library?.boards ?? []).filter(b =>
    !embeddedPath.test(b.path) || !!search.trim() || scope.endsWith('assets/')), [library,search,scope])
  const boards = listedBoards.filter(b => !openOnly && (isTag(scope) ? b.tags?.includes(scope) : b.path.startsWith(scope))
    && [b.path,...(b.tags??[])].join('\n').toLowerCase().includes(search.trim().toLowerCase()))

  const documents = [...boards.map(note=>({note,board:true as const})),...filtered]
  const {pinned,rest} = folderPins(documents.sort((a,b)=>b.note.modified-a.note.modified),pins,scope)
  const rows = [...pinned,...rest]
  const results = rows.filter((row): row is typeof index[number] => 'pending' in row)

  function indexDrawing(board: Board) {
    const {path,modified,tags} = board
    const parent = folder(path).slice(0,-1)
    setLibrary(prev => prev && ({
      ...prev,
      folders: parent && !prev.folders.includes(parent) ? [...prev.folders,parent] : prev.folders,
      boards: [{path,modified,tags},...prev.boards.filter(b => b.path !== path)],
    }))
  }

  async function openDrawing(path:string) {
    if (!library || busy) return
    setBusy(true)
    try {
      setDrawing(await window.meshwork.loadBoard({root:library.root,path}))
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function renameDrawing(source:Board,name:string):Promise<Board> {
    if (!library) throw new Error('Library changed.')
    const path = folder(source.path)+name+'.excalidraw'
    const next = await window.meshwork.changeLibrary({
      kind:'renameBoard',root:library.root,path:source.path,revision:source.revision,name,
    })
    setLibrary(await moveShortcuts(next,source.path,path))
    setSearch('')
    return {...source,path,modified:next.boards.find(b=>b.path===path)?.modified ?? source.modified}
  }

  async function removeDrawing(board: BoardInfo) {
    if (!library || locked) return
    setBusy(true)
    try {
      const removed = await window.meshwork.trashBoard({root:library.root,...board,language:tr.language})
      if (removed) {
        const updated = await moveShortcuts(library,board.path)
        setLibrary({...updated,boards:updated.boards.filter(b => b.path !== board.path)})
        setError('')
      }
    } catch (e) { setError(tr(errorMessage(e))) }
    finally { setBusy(false) }
  }

  function insertDrawing(range:{from:number;to:number}) {
    if (!note || busy || (dirty && error)) return
    const view=editor.current
    const separator=body.includes('\r\n') ? '\r\n' : '\n'
    const offset=(pos:number)=>view ? view.state.doc.sliceString(0,pos,separator).length : body.length
    const from=offset(range.from)
    const to=offset(range.to)
    const path=folder(note.path)+'assets/'+crypto.randomUUID()+'.excalidraw'
    void newDrawing(path,undefined,{from,to}).catch(e=>setError(errorMessage(e)))
  }

  async function newDrawing(path:string, file?:File, insert?:{from:number;to:number}) {
    if (!library) return
    setBusy(true)
    try {
      if (file && file.size > maxBoardBytes) throw new Error(tr("Drawing exceeds 32 MiB."))
      const content = file ? await file.text() : insert ? emptyBoard : boardSource?.body ?? emptyBoard
      checkBoard(content)
      const preview = insert ? document.createElement('canvas').toDataURL().split(',')[1] : undefined
      const initialTags = !insert && !file && !boardSource && isTag(scope) ? [scope] : undefined
      const board = await window.meshwork.saveBoard({root:library.root,path,body:content,revision:null,preview,tags:initialTags})
      setError('')
      indexDrawing(board)
      if (insert && note) {
        const link=boardLink(path.slice(folder(note.path).length))
        setBody(body.slice(0,insert.from)+link+body.slice(insert.to))
      } else {
        const nextScope = isTag(scope) && board.tags?.includes(scope) ? scope : file ? activeFolder : folder(path)
        if (scope !== nextScope) select(firstNote(nextScope))
        setScope(nextScope); setSearch(''); setOpenOnly(false)
      }
      setCreating(undefined)
      setBoardSource(undefined)
      setDrawing(board)
    } finally { setBusy(false) }
  }

  function select(next?: Note) {
    setNote(next)
    setTags(next?.tags??[])
    setDraftTitle(undefined)
    setBody(next ? noteBody(next) : '')
    setError('')
  }

  function showDocumentMenu(item:Note | BoardInfo,source:HTMLElement,point?:{x:number;y:number}) {
    const popup = menu.current
    if (!popup || locked) return
    if (popup.matches(':popover-open')) {
      popup.hidePopover()
      if (!point && menuItem===item) return
    }
    // Render the correct actions before measuring and focusing the popover.
    flushSync(() => setMenuItem(item))
    const rect=source.getBoundingClientRect()
    popup.showPopover({source})
    const x=point?.x ?? rect.right-popup.offsetWidth
    const y=point?.y ?? rect.bottom+4
    popup.style.left=Math.max(8,Math.min(x,window.innerWidth-popup.offsetWidth-8))+'px'
    popup.style.top=Math.max(8,y+popup.offsetHeight+8>window.innerHeight ?
      (point?.y ?? rect.top)-popup.offsetHeight-4 : y)+'px'
    popup.querySelector('button')?.focus({preventScroll:true})
  }

  async function documentAction(action:'pin'|'link'|'move'|'copy'|'pdf'|'trash') {
    menu.current?.hidePopover()
    const n=menuItem
    if (!n || locked || !library) return
    if ('revision' in n ? !library.notes.includes(n) : !library.boards.includes(n)) return
    if (action==='pin') {
      const next=pins.has(n.path) ? new Set([...pins].filter(path=>path!==n.path)) : new Set([n.path,...pins])
      void savePreferences(prefs,next)
      return
    }
    if (action==='link') return setLinkPath(n.path)
    if (!('revision' in n)) {
      if (action==='trash') return removeDrawing(n)
      setBusy(true)
      try {
        const source = await window.meshwork.loadBoard({root:library.root,path:n.path})
        if (source.modified !== n.modified) throw new Error(tr("Drawing changed on disk. Refresh before moving."))
        if (action==='pdf') {
          await exportDrawingPdf(library.root,source)
          return
        }
        setBoardSource(source)
        setDestination(folder(n.path))
        if (action==='move') setOperation('move')
        else {
          setName(n.path.slice(folder(n.path).length).replace(/\.excalidraw$/i,'')+' copy')
          setCreating('drawing')
        }
      } catch (e) { setError(errorMessage(e)) }
      finally { setBusy(false) }
      return
    }
    if (action==='pdf') {
      setBusy(true)
      void window.meshwork.exportNotePdf({root:library.root,path:n.path,revision:n.revision})
        .catch(e=>setError(errorMessage(e))).finally(()=>setBusy(false))
      return
    }
    if (action==='trash') return void remove(n)
    if (n!==note) select(n)
    setDestination(noteFolder(n.path))
    if (action==='move') setOperation('move')
    else { setName(noteTitle(n,debugMode)+' copy'); setCreating('copy') }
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
        const source = boardSource ?? note
        if (!source) return
        next = await window.meshwork.changeLibrary({kind:'move',root,path:source.path,revision:source.revision,folder:destination.slice(0,-1)})
        const movedPath = destination+source.path.split('/').at(-1)
        nextScope = destination
        if (!boardSource) nextPath = movedPath
        next=await moveShortcuts(next,source.path,movedPath)
        setBoardSource(undefined)
      } else if (operation === 'create') {
        next = await window.meshwork.changeLibrary({kind:'create',root,path:activeFolder+name})
        nextScope = activeFolder+name+'/'
      } else if (operation === 'rename') {
        next = await window.meshwork.changeLibrary({kind:'rename',root,path,name})
        nextScope = folder(path)+name+'/'
        next=await moveShortcuts(next,activeFolder,nextScope)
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

  const [pendingRefresh,setPendingRefresh]=useState(0)
  const [syncError,setSyncError]=useState('')
  const [calendarVersion,setCalendarVersion]=useState(0)
  const [syncRequest,setSyncRequest]=useState(0)
  const syncing=!!taskCalendar && taskCalendar.root===library?.root
  useEffect(()=>setLibraryRoot(library?.root ?? ''),[library?.root,setLibraryRoot])
  useEffect(()=>{
    if (!syncing) { setSyncError(''); return }
    const request=()=>setSyncRequest(n=>n+1)
    const timer=setInterval(()=>{ if (!document.hidden) request() },60000)
    window.addEventListener('focus',request)
    return ()=>{ clearInterval(timer); window.removeEventListener('focus',request) }
  },[syncing])
  useEffect(()=>{
    if (!syncing || locked || creating) return
    let active=true
    const timer=setTimeout(()=>{
      void window.meshwork.syncTasks().then(result=>{
        if (result.changed) setPendingRefresh(n=>n+1)
        if (result.refresh) setCalendarVersion(n=>n+1)
        if (active) {
          const first=result.errors[0]
          setSyncError(first ? first.title+' · '+tr(first.message)+(result.errors.length>1 ? ' (+'+(result.errors.length-1)+')' : '') : '')
        }
      },e=>{if (active) setSyncError(tr(errorMessage(e)))})
    },350)
    return ()=>{ active=false; clearTimeout(timer) }
  },[syncing,taskCalendar,library,locked,creating,syncRequest])
  useEffect(()=>{
    function changed(e:StorageEvent) {
      if (e.key==='meshwork.notch.change') setPendingRefresh(n=>n+1)
    }
    window.addEventListener('storage',changed)
    return ()=>window.removeEventListener('storage',changed)
  },[])
  const showingLibrary = visible || !!planner || targetsVisible
  useEffect(()=>{
    if (!showingLibrary || window.meshwork.platform !== 'darwin') return
    function resume() {
      if (!document.hidden) setPendingRefresh(n=>n+1)
    }
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('focus',resume)
    const timer=setInterval(resume,45000)
    return ()=>{
      clearInterval(timer)
      window.removeEventListener('focus',resume)
      document.removeEventListener('visibilitychange',resume)
    }
  },[showingLibrary])

  // Keep the editor interactive. Discard stale reads if editing or navigation
  // starts during a scan, and retry once the current document is safe to update.
  useLayoutEffect(()=>{
    if (!pendingRefresh || locked || creating || !showingLibrary) return
    let active=true
    const timer=setTimeout(()=>{
      void window.meshwork.loadLibrary().then(next=>{
        if (!active) return
        setPendingRefresh(0)
        applyLibrary(next,'background')
      },e=>{
        if (active) { setPendingRefresh(0); setError(errorMessage(e)) }
      })
    },200)
    return ()=>{ active=false; clearTimeout(timer) }
  },[pendingRefresh,locked,creating,showingLibrary,library,note,activeFolder])

  function applyLibrary(next:Library,mode:'choose'|'refresh'|'background') {
    const choose=mode==='choose'
    const background=mode==='background'
    // CodeMirror rebuilds its formatting extensions when the board list changes.
    if (background && library && library.root===next.root &&
        JSON.stringify(library.boards)===JSON.stringify(next.boards)) {
      next={...next,boards:library.boards}
    }
    setLibrary(next)
    if (next.root !== library?.root) {
      setLocal(loadPreferences(next.root))
      setPreferenceError(false)
      setLegacyPins(loadPins(next.root))
      setSharingError(false)
    }
    if (mode==='refresh') setSharingError(false)
    if (!choose && activeFolder && !libraryFolders(next).includes(activeFolder)) setScope('')
    if (choose) { setTargetId(undefined); setQuick(''); setDraft(''); setSearch(''); setScope(''); setOpenOnly(false) }
    const current=next.notes.find(n=>!choose && n.path===note?.path) ?? next.notes[0]
    if (background && current?.path===note?.path && current?.revision===note?.revision) setNote(current)
    else select(current)
  }

  async function refresh(choose:boolean|'cloud' = false) {
    setBusy(true)
    try {
      const next = await (choose === 'cloud' ? window.meshwork.useCloudLibrary() : choose ? window.meshwork.chooseLibrary() : window.meshwork.loadLibrary())
      if (!next) return
      applyLibrary(next,choose ? 'choose' : 'refresh')
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  useEffect(() => {
    if ((visible || planner || targetsVisible) && !locked && !creating) void refresh()
  }, [visible, !!planner, targetsVisible])

  useEffect(() => {
    if (!dirty && !saving && !busy) return
    function guard(event: BeforeUnloadEvent) {
      if (!window.confirm(tr("A document operation is pending. Close and discard unsaved changes?"))) {
        event.preventDefault()
        event.returnValue = false
      }
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, saving, busy])

  function update(saved: Note, open=false) {
    if (!isStandalone(saved.path)) {
      if (open) select(saved)
      else setNote(saved) // Keep edits typed while autosave was running.
    }
    setLibrary(prev => prev && withSavedSource(prev,saved))
    setError('')
  }

  async function save() {
    if (!library || !note || !dirty || saving || busy || creating) return
    setSaving(true)
    try {
      update(await window.meshwork.saveNote({ root: library.root, path: note.path, revision: note.revision, ...noteEdit(note,currentTitle,body), tags }))
    } catch (e) { setError(errorMessage(e)) }
    finally { setSaving(false) }
  }

  useEffect(() => {
    if (!dirty || error || saving || busy || creating) return
    const timer = setTimeout(() => void save(), 650)
    return () => clearTimeout(timer)
  }, [body, currentTitle, tags, dirty, error, saving, busy, creating])

  async function remove(target = note) {
    if (!library || !target || locked) return false
    setBusy(true)
    try {
      const removed = await window.meshwork.trashNote({ root: library.root, path: target.path, revision: target.revision })
      if (!removed) return false
      if (isStandalone(target.path)) {
        setLibrary({...library,standalone:library.standalone?.filter(n=>n.path!==target.path)})
        return true
      }
      const updated=await moveShortcuts(library,target.path)
      const notes = library.notes.filter(n => n.path !== target.path)
      const position = results.findIndex(r => r.note.path === target.path)
      const next = results[position+1] ?? results[position-1]
      setLibrary({ ...updated, notes })
      if (note?.path !== target.path) return true
      if (!next) { setOpenOnly(false); setSearch(''); setScope('') }
      select(next?.note ?? notes[0])
      return true
    } catch (e) { setError(errorMessage(e)); return false }
    finally { setBusy(false) }
  }

  const titleInput=useRef<HTMLInputElement>(null)
  const focusTitlePath=useRef<string | null>(null)
  useLayoutEffect(()=>{
    if (busy || !focusTitlePath.current) return
    if (note?.path===focusTitlePath.current) titleInput.current?.focus()
    focusTitlePath.current=null
  },[busy,note?.path])

  function newNote() {
    if (!library || locked) return
    showDocuments()
    const path=activeFolder+'Note-'+crypto.randomUUID()+'.md'
    void create(path,'',isTag(scope)?[scope]:[],'').catch(e=>setError(errorMessage(e)))
  }

  async function create(path: string, content: string, initialTags:string[] = [], initialTitle=title(path)) {
    if (!library) return
    setBusy(true)
    try {
      const saved = await window.meshwork.saveNote({ root: library.root, path, revision: null, ...noteEdit({path,body:''},initialTitle,content), tags:initialTags })
      if (!initialTitle) focusTitlePath.current=saved.path
      update(saved,true)
      setCreating(undefined)
      setOpenOnly(false)
      setSearch('')
      setScope(isTag(scope) && saved.tags?.includes(scope) ? scope : noteFolder(saved.path))
    } finally { setBusy(false) }
  }

  function today() {
    const day = dayKey()
    const path = 'Daily/' + day + '.md'
    const existing = library?.notes.find(n => n.path === path)
    if (existing) { setOpenOnly(false); setScope(''); setSearch(''); select(existing) }
    else void create(path, '## Plan\n\n- [ ] \n\n## Notes\n\n').catch(e => setError(errorMessage(e)))
  }

  async function promote(source:Note,item:Action) {
    if (!library || locked || !item.schedule) return
    setBusy(true)
    try {
      const existing=taskDocument(library,item.schedule.id)
      if (existing) { openNote(existing); return }
      const next=await window.meshwork.changeLibrary({kind:'promote',root:library.root,path:source.path,revision:source.revision})
      setLibrary(next)
      const saved=taskDocument(next,item.schedule.id)
      if (!saved) throw new Error(tr("Library unavailable."))
      openNote(saved)
    } finally { setBusy(false) }
  }

  async function write(path: string, revision: string | null, content: string) {
    if (!library || locked) throw new Error(tr("Finish saving your document first."))
    setBusy(true)
    try {
      const previous=library.notes.find(n=>n.path===path)
      const saved = await window.meshwork.saveNote({ root: library.root, path, revision, body: content, tags:previous?.tags, title:previous?.title })
      update(saved,true)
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
    else if (plannerSources(library).flatMap(n => actions(n.body)).filter(i => i.schedule?.id === id).length > 1) {
      throw new Error(tr("Duplicate action ID. Remove the copied metadata from the duplicate line first."))
    }
    delegate(item.text, { id, text: item.text, root: library.root, path: source.path })
  }

  async function renameTag(from:string,to:string) {
    if (locked || !library) return
    const notes=library.notes.filter(n=>n.tags?.includes(from)).map(({path,revision})=>({path,revision}))
    setBusy(true)
    try {
      const boards=standaloneBoards.filter(b=>b.tags?.includes(from)).map(({path,modified})=>({path,modified}))
      const next=await window.meshwork.changeLibrary({kind:'renameTag',root:library.root,from,to,notes,boards})
      setLibrary(next)
      if (scope===from) setScope(to)
      select(next.notes.find(n=>n.path===note?.path))
    } catch (e) {
      setError(tr(errorMessage(e)))
    } finally { setBusy(false) }
  }

  function openNote(target?: Note, scope = '') {
    if (!locked && (target || scope)) { setOpenOnly(false); setScope(scope); setSearch(''); select(scope ? firstNote(scope) : target) }
    showDocuments()
  }

  useEffect(()=>{
    function readingNote(event:Event) {
      const {root,id,title,content,link}= (event as CustomEvent).detail
      if (locked || !library || library.root!==root) {
        window.alert(tr('Finish editing your document first.'))
        return
      }
      const path='Reading/'+id+'.md'
      const previous=library.notes.find(n=>n.path===path)
      if (previous && !content) { openNote(previous); return }
      setBusy(true)
      void window.meshwork.saveNote({root,path,title:previous?.title??title,revision:previous?.revision??null,
        tags:previous?.tags,body:[previous?.body,content??link].filter(Boolean).join('\n\n')})
        .then(saved=>{update(saved,true);setOpenOnly(false);setSearch('');setScope('');showDocuments()})
        .catch(e=>window.alert(errorMessage(e))).finally(()=>setBusy(false))
    }
    window.addEventListener('reading-note',readingNote)
    return ()=>window.removeEventListener('reading-note',readingNote)
  })

  function rowActions(item: Note | BoardInfo, label: string) {
    const drawing = !('revision' in item)
    return {
      onContextMenu(event: React.MouseEvent<HTMLDivElement>) {
        event.preventDefault()
        showDocumentMenu(item,event.currentTarget,{x:event.clientX,y:event.clientY})
      },
      button: <button className="icon-button note-actions" title={drawing ? tr("More actions") : tr("Note actions")}
        aria-label={(drawing ? tr("More actions") : tr("Note actions for"))+' '+label}
        disabled={locked} popoverTarget="note-actions" onClick={event=>{
          event.preventDefault()
          showDocumentMenu(item,event.currentTarget)
        }}><Ellipsis size={18}/></button>,
    }
  }

  function noteRow({note:n,pending,tags}: (typeof index)[number]) {
    const actions = rowActions(n,noteTitle(n,debugMode))
    return <div className="note-row" key={n.path} onContextMenu={actions.onContextMenu}>
      <button disabled={locked} className={n.path === note?.path ? 'current' : ''} onClick={() => select(n)}>
        <b>{pins.has(n.path) && <Pin size={13} className="note-pin" aria-label={tr("Pinned in folder")}/>}{prefs.icons[n.path] && prefs.icons[n.path]+' '}{noteTitle(n,debugMode)}</b><span>{noteFolder(n.path)} {new Date(n.modified).toLocaleDateString(tr.language)}</span>
        {openOnly ? <span>{pending.map(i => listText(i.text)).join(" · ")}</span> : <NoteExcerpt body={noteBody(n)}/>}
        {!!tags.length && <span className="row-tags">{tags.join(' · ')}</span>}
      </button>
      {actions.button}
    </div>
  }

  const moving = boardSource ?? note
  const drawingName = name.trim().replace(/\.excalidraw$/i,'').trim()
  return <>
    {slots.librarySettings && createPortal(<>
      {library && <p title={library.root}>{library.root.replace(/^.*\/com~apple~CloudDocs(?=\/|$)/,'iCloud Drive')}</p>}
      <div className="actions">
        <button type="button" className="button secondary" disabled={locked} onClick={() => void refresh(true)}><FolderOpen size={15}/>{tr("Choose library")}</button>
        {window.meshwork.platform === 'darwin' && !library?.root.endsWith('/com~apple~CloudDocs/Meshwork') &&
          <button type="button" className="button secondary" disabled={locked} onClick={() => void refresh('cloud')}>{tr("Use iCloud Drive / Meshwork")}</button>}
      </div>
      <small className="muted">{dirty || saving ? tr("Finish saving your note before switching libraries.") : tr("Switching libraries takes effect immediately. Existing files stay in place.")}</small>
      {error && <p role="alert" className="form-error">{error}</p>}
      {library && <>
        <SidebarLimits prefs={local} save={saveLocal}/>
        <small className="muted">{tr('Favorites, icons and pins are shared with everyone who can access this library.')}</small>
        {hasLegacy && <button type="button" className="button secondary" disabled={locked || library.shortcutsUnavailable} onClick={()=>{
          const merged=mergeShortcuts(shared,local,legacyPins)
          void savePreferences({...local,favorites:merged.favorites,icons:merged.icons},new Set(merged.pins),true)
        }}>{tr('Import local favorites, icons and pins')}</button>}
        {shortcutWarning && <p role="alert" className="form-error">{shortcutWarning}</p>}
      </>}
      {preferenceError && <p role="alert" className="form-error">{tr('Could not save note preferences on this device.')}</p>}
    </>,slots.librarySettings)}
    <LibraryTools root={library?.root ?? ''} shortcuts={library && <NoteShortcuts notes={library.notes} prefs={prefs}
      current={visible ? note?.path : undefined} locked={locked} open={openNote} debugMode={debugMode}/>}
      renameTag={renameTag} autosaving={autosaving} debugMode={debugMode} folders={folders} slots={focused ? {...slots,sidebar:null} : slots} entries={index} boards={standaloneBoards} openDrawing={path=>{showDocuments(); void openDrawing(path)}} counts={counts} tasks={tasks} locked={locked || !library} open={openNote} openTask={openTask}
      create={newNote}/>
    {targetsVisible && (library ? <Targets key={library.root} library={library} id={targetId} select={setTargetId}
      locked={locked} save={saveTarget} trash={trashSubtarget} error={error} refresh={()=>void refresh()} openNote={openNote} openDrawing={path=>{showDocuments(); void openDrawing(path)}}/> :
      <div className="content-page">{error || tr('Opening library…')}<button className="button secondary" disabled={busy} onClick={()=>void refresh()}>{tr("Refresh")}</button></div>)}
    {planner ? <Planner recentLimit={prefs.recentLimit} icons={prefs.icons} syncing={syncing} calendarVersion={calendarVersion} requestSync={()=>setSyncRequest(n=>n+1)}
      syncError={syncError} debugMode={debugMode} trashNote={remove} openTarget={openTarget} quick={quick} setQuick={setQuick} openInbox={openInbox} page={planner} source={source} clearSource={clearSource} draft={draft} setDraft={setDraft} library={library} locked={locked} error={error}
    refresh={() => void refresh()} write={write} promote={promote} tasks={tasks} openTask={openTask}
    delegate={hasProjects ? send : undefined} openNote={openNote}/> : visible && <div data-autosaving={autosaving || undefined} className={focused ? "task-layout docs docs-focused" : "task-layout docs"}>
    {!focused && <section className="docs-index">
      <div className="docs-toolbar">
        <button className="button primary" aria-label={tr("New note")} title={tr("New note")} disabled={!library || locked} onClick={newNote}><Plus size={16}/><b>{tr("New note")}</b><b>{tr("Note")}</b></button>
        <button className="button secondary" aria-label={tr("New drawing")} title={tr("New drawing")} disabled={!library || locked} onClick={() => {
          setDestination(activeFolder); setName(''); setCreating('drawing')
        }}><PencilRuler size={15}/>{tr("Drawing")}</button>
        <button className="icon-button" popoverTarget="document-actions" title={tr("More actions")} aria-label={tr("More document actions")} disabled={locked}><Ellipsis size={18}/></button>
        <div className="task-row-menu docs-menu" id="document-actions" popover="auto" onClick={e => e.currentTarget.hidePopover()}>
          <button disabled={!library || locked} onClick={today}><CalendarDays size={16}/>{tr("Daily note")}</button>
          <button disabled={!library || locked} onClick={() => importer.current?.click()}><Upload size={16}/>{tr("Import drawing")}</button>
          <button disabled={locked} onClick={() => void refresh()}><RefreshCw size={16}/>{tr("Refresh from disk")}</button>
        </div>
        <input type="file" hidden ref={importer} accept=".excalidraw,.json" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void newDrawing((isTag(scope) ? '' : scope)+file.name.replace(/\.(excalidraw|json)$/i,'')+'.excalidraw',file).catch(e => setError(errorMessage(e)))
        }}/>
      </div>
      <input type="search" placeholder={tr("Search titles and text")} aria-label={tr("Search documents")} value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="folder-filter">
      <select value={scope} aria-label={tr("Folder or tag")} disabled={locked} onChange={e => {
        const next = e.target.value
        setScope(next)
        setSearch('')
        setOpenOnly(false)
        select(firstNote(next))
      }}>
        <option value="">{tr("All documents (")}{index.length + listedBoards.length})</option>
        <optgroup label={tr("Folders")}>{folders.map(f => <option key={f}>{f}</option>)}</optgroup>
        <optgroup label={tr("Tags")}>{counts.map(([tag,count]) => <option key={tag} value={tag}>{tag} ({count})</option>)}</optgroup>
      </select>
      <button className="icon-button" title={tr("New folder")} aria-label={tr("New folder")} disabled={!library || locked} onClick={() => setOperation('create')}><FolderPlus size={17}/></button>
      {activeFolder && !virtualCalendar && <>
        <button className="icon-button" title={tr("Rename folder")} aria-label={tr("Rename folder")} disabled={locked} onClick={() => setOperation('rename')}><FolderPen size={16}/></button>
        <button className="icon-button" title={tr("Delete empty folder")} aria-label={tr("Delete empty folder")} disabled={locked} onClick={() => setOperation('remove')}><Trash2 size={15}/></button>
      </>}
      </div>
      <div className="segment docs-filter">
        <button className={!openOnly ? 'selected' : ''} onClick={() => setOpenOnly(false)}>{tr("All")}</button>
        <button className={openOnly ? 'selected' : ''} onClick={() => setOpenOnly(true)}>{tr("Open items ·")} {index.reduce((count,n) => count+n.pending.length,0)}</button>
      </div>
      <div className="docs-results" onScroll={()=>menu.current?.hidePopover()}>
        {rows.map(row => {
          if (!('board' in row)) return noteRow(row)
          const board = row.note
          const embedded = embeddedPath.test(board.path)
          const label = embedded ? tr("Embedded drawing ·")+' '+board.path.split('/').at(-1)?.slice(0,8) : board.path.slice(folder(board.path).length).replace(/\.excalidraw$/i,'')
          const actions = embedded ? undefined : rowActions(board,label)
          return <div className="note-row" key={board.path} onContextMenu={actions?.onContextMenu}>
            <button disabled={locked} title={board.path} onClick={() => void openDrawing(board.path)}>
              <b>{pins.has(board.path) && <Pin size={13} className="note-pin" aria-label={tr("Pinned in folder")}/>}<PencilRuler size={14}/> {label}</b>
              <span>{folder(board.path)} {tr("Drawing ·")} {new Date(board.modified).toLocaleDateString(tr.language)}</span>
              {!!board.tags?.length && <span className="row-tags">{board.tags.join(' · ')}</span>}
            </button>
            {actions?.button}
          </div>
        })}
        {!busy && !rows.length && <p className="muted">{index.length ? tr("No matching notes.") : tr("No notes yet.")}</p>}
      </div>
      <div ref={menu} className="task-row-menu docs-menu" id="note-actions" popover="auto">
        <button disabled={library?.shortcutsUnavailable} onClick={()=>void documentAction('pin')}>{menuPinned?<><PinOff size={16}/>{tr("Unpin from folder")}</>:<><Pin size={16}/>{tr("Pin in folder")}</>}</button>
        <button onClick={()=>void documentAction('link')}><Target size={16}/>{tr("Link to target")}</button>
        <button onClick={()=>void documentAction('move')}><FolderInput size={16}/>{menuBoard ? tr("Move drawing") : tr("Move note")}</button>
        <button onClick={()=>void documentAction('copy')}><Copy size={16}/>{tr("Save a copy")}</button>
        <button onClick={()=>void documentAction('pdf')}><FileDown size={16}/>{tr("Export PDF")}</button>
        <button onClick={()=>void documentAction('trash')} className="task-menu-delete"><Trash2 size={16}/>{tr("Move to Trash")}</button>
      </div>

      {linkPath && <LinkTargetDialog resource={{kind:'note',path:linkPath}} targets={library?.targets??[]} save={saveTarget} close={()=>setLinkPath(undefined)}/>}
      {!!library?.skipped.length && <details><summary>{library.skipped.length} {tr("unavailable or over limit")}</summary>{library.skipped.join(', ')}</details>}
    </section>}
    <section className="docs-pane">
      {!note && focusToggle}
      {shortcutWarning && <p role="alert" className="docs-warning">{shortcutWarning}</p>}
      {preferenceError && <p role="alert" className="docs-warning">{tr('Could not save note preferences on this device.')}</p>}
      {error && <div role="alert" className="docs-warning">{error}
        {dirty && <div className="actions">
          <button className="button secondary" disabled={saving || busy} onClick={() => void save()}>{tr("Save")}</button>
          <button className="button secondary" disabled={saving || busy} onClick={() => { setDestination(noteFolder(note!.path)); setName(noteTitle(note!,debugMode)+' copy'); setCreating('copy') }}>{tr("Save a copy")}</button>
          <button className="button secondary" disabled={saving || busy} onClick={() => {
            if (window.confirm(tr("Discard your changes and read from disk?"))) void refresh()
          }}>{tr("Discard & reload")}</button>
        </div>}
      </div>}
      {note ? <>
        {!focused && <Backlinks resource={{kind:'note',path:note.path}} targets={library?.targets??[]} save={saveTarget} open={openTarget} locked={locked}/>}
        <div className="docs-head">
          <div>{!focused && <button className="note-folder" title={tr("Move note")} aria-label={tr("Move note")} disabled={locked}
              onClick={() => { setDestination(noteFolder(note.path)); setOperation('move') }}>
              {noteFolder(note.path) || tr('Library root')} <ChevronDown size={13}/>
            </button>}
            <NoteDecoration key={note.path} path={note.path} prefs={prefs} save={savePreferences} disabled={busy || writingShortcuts || !!library?.shortcutsUnavailable}>
              <input ref={titleInput} className="note-title" maxLength={1024} aria-label={tr("Note title")} placeholder={tr("Untitled")} readOnly={busy}
                value={currentTitle} onChange={e => setDraftTitle(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) editor.current?.focus()
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save() }
                }}/>
            </NoteDecoration>
          </div>
          <span role="status" className="docs-save-status">{autosaving ? tr('Saving…') : ''}</span>
          {items.length > 0 && <button type="button" className="icon-button items-toggle" aria-expanded={showItems}
            aria-controls="note-action-items" title={itemsToggleLabel} aria-label={itemsToggleLabel} onClick={()=>setShowItems(value=>!value)}>
            {showItems ? <PanelBottomClose size={18}/> : <PanelBottomOpen size={18}/>}
          </button>}
          <FavoriteButton path={note.path} prefs={prefs} save={savePreferences} disabled={busy || writingShortcuts || !!library?.shortcutsUnavailable}/>
          <button type="button" className="icon-button outline-toggle" aria-expanded={outline}
            title={tr("Table of contents")} aria-label={tr("Table of contents")} onClick={()=>setOutline(!outline)}>
            <ListTree size={18}/>
          </button>
          <button type="button" className="icon-button docs-share" title={tr("Forward to chat")} aria-label={tr("Forward to chat")}
            disabled={locked} onClick={()=>setSharing(true)}><Forward size={18} aria-hidden="true"/></button>
          {focusToggle}
        </div>
        {taskDocumentId(note.path) && <button className="task-origin" disabled={!origin || locked}
          title={origin?.task.text ?? tr("Task unavailable")} onClick={()=>origin && openInbox(origin.source)}>
          <strong><ListChecks size={15}/>{tr("Task")}</strong>
          {origin ? <>
            {origin.task.schedule?.plan && <span>{origin.task.schedule.plan} {origin.task.schedule.time}</span>}
            {origin.task.schedule?.due && <span>{tr("Due")} {origin.task.schedule.due}</span>}
            <span>{tr(origin.task.done ? "Completed" : "Incomplete")}</span><ArrowUpRight size={14}/>
          </> : <span>{tr("Task unavailable")}</span>}
        </button>}
        {!focused && <NoteTagBar key={note.path} tags={tags} counts={counts} locked={locked} busy={busy}
          change={next=>{
            setTags(next)
            if (isTag(scope) && !next.includes(scope)) setScope('')
          }} filter={tag=>{setScope(scope===tag?'':tag); setSearch(''); setOpenOnly(false)}}/>}
        <div className="note-workspace">
          <Suspense fallback={tr('Loading editor…')}>
            <NoteEditor taskTags={()=>tagCounts(plannerSources(library).flatMap(n=>actions(n.body).map(i=>({tags:i.schedule?.tags ?? []}))))}
              closeOutline={outline ? ()=>setOutline(false) : undefined} key={JSON.stringify([library!.root,note.path,tr.language])} editor={editor} body={body} busy={busy}
              drawing={{root:library!.root,path:note.path,boards:library!.boards,open:openDrawing}} imageBusy={setBusy} insertDrawing={insertDrawing} change={setBody} save={save}/>
          </Suspense>
        </div>
        {items.length > 0 && <div id="note-action-items" className="docs-items" hidden={!showItems}>
          <h3>{tr("Action items ·")} {items.filter(i => i.done).length}/{items.length}</h3>
          {items.map(item => <div key={item.index}>
            <label><input type="checkbox" disabled={busy} checked={item.done} onChange={() => setBody(toggleAction(body,item))}/>{item.text}</label>
            {!item.done && <button className="button secondary" title={hasProjects ? tr("Review this item before sending") : tr("Create a project first")} data-unavailable={!hasProjects || undefined} disabled={!hasProjects || locked} onClick={() => void send(note,item).catch(e => setError(errorMessage(e)))}><Play size={13}/>{tr("New task")}</button>}
          </div>)}
          {!hasProjects && <small>{tr("Create a project to delegate an item.")}</small>}
        </div>}
      </> : <div className="empty-state"><span className="empty-icon"><BookOpen size={26}/></span><h1>{busy ? tr("Opening library…") : tr("Your document library")}</h1><p>{tr("Create a Markdown note or choose a folder with existing notes.")}</p></div>}
    </section>
    {sharing && note && <ShareNoteDialog bots={bots} title={noteTitle(note,debugMode)} body={body}
      close={()=>setSharing(false)} sent={id=>{setSharing(false); openChat(id)}}/>}
    {drawing && library && <Drawing root={library.root} board={drawing} counts={counts} rename={renameDrawing} close={(saved,filter) => {
      indexDrawing(saved)
      if (filter) { setScope(scope===filter?'':filter); setSearch(''); setOpenOnly(false) }
      else if (!embeddedPath.test(saved.path) && isTag(scope) && !saved.tags?.includes(scope)) setScope('')
      setDrawing(undefined)
    }}/>}
    {operation === 'move' && moving ? <DialogForm title={boardSource ? tr("Move drawing") : tr("Move note")} action={tr("Move")} close={() => { if (!busy) { setOperation(undefined); setBoardSource(undefined) } }}
      submitDisabled={destination === folder(moving.path)} submit={() => organize()}>
      <p>{boardSource ? boardSource.path : noteTitle(moving,debugMode)}</p>
      {!boardSource && note && folder(note.path) !== noteFolder(note.path) && <small>{tr("Stored in")} {folder(note.path)} {tr("on disk. Choose Calendar to move the original file there.")}</small>}
      <FolderPicker folders={folders} value={destination} change={setDestination}/>
    </DialogForm> : operation && operation !== 'move' && <FolderDialog mode={operation} folder={activeFolder} close={() => { if (!busy) setOperation(undefined) }} save={organize}/>}
    {creating === 'drawing' ? <DialogForm title={boardSource ? tr("Save a copy") : tr("New drawing")} action={tr("Create")} close={() => { if (!busy) { setCreating(undefined); setBoardSource(undefined) } }}
      submit={() => newDrawing(destination + (drawingName || defaultDrawing) + '.excalidraw')}>
      <FolderPicker folders={folders} value={destination} change={setDestination}/>
      <label>{tr("Drawing name (optional)")}<input autoFocus pattern="[^/]+" value={name} onChange={e => setName(e.target.value)} placeholder={defaultDrawing}/></label>
      <small>{tr("Saved as an editable .excalidraw file in this library.")}</small>
    </DialogForm> : creating === 'copy' && <DialogForm title={tr("Save a copy")} action={tr("Create")} close={() => { if (!busy) setCreating(undefined) }} submit={async () => {
      const path = destination+name.trim().replace(/\.md$/i,'') + '.md'
      await create(path, relocateImages(body,note!.path,path), tags)
    }}>
      <FolderPicker folders={folders} value={destination} change={setDestination}/>
      <label>{tr("Note name")}<input autoFocus required value={name} onChange={e => setName(e.target.value)} placeholder={tr("Weekly review")}/></label>
      <small>{tr("Folders are created automatically. Files use the .md extension.")}</small>
    </DialogForm>}
  </div>}
  </>
}
