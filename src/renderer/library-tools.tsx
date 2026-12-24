import type { BoardInfo } from '../shared/boards.ts'
import { useText } from './language.ts'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { ChevronRight, FileText, Folder, History, ListChecks, PencilRuler, Search, SquarePen } from 'lucide-react'
import { sidebarFolders, noteLabel, tagName, type Note } from '../shared/library.ts'
import type { Task } from '../shared/workflow.ts'
import { clearSearches, recentSearches, rememberSearch } from './search-history.ts'
import { Modal } from './forms.tsx'

export type ToolSlots = { toolbar: HTMLElement | null; sidebar: HTMLElement | null; librarySettings: HTMLElement | null }
type Entry = { note: Note; text: string }

function SearchHistory({root,select}:{root:string; select(term:string):void}) {
  const tr=useText()
  const [terms,setTerms]=useState(()=>recentSearches(root))
  if (!terms.length) return <div className="muted search-empty">{tr('No recent searches.')}</div>
  return <div className="search-history">
    <div className="search-history-heading">
      <span>{tr('Recent searches')}</span>
      <button onClick={()=>{ clearSearches(root); setTerms([]) }}>{tr('Clear history')}</button>
    </div>
    {terms.map(term=><button key={term} onClick={()=>select(term)}>
      <History size={16}/><span>{term}</span>
    </button>)}
  </div>
}

export function LibraryTools({ root, shortcuts, renameTag, autosaving, debugMode, folders, slots, entries, boards, openDrawing, counts, tasks, locked, open, openTask, create }: {
  root:string; boards:BoardInfo[]; openDrawing(path:string):void
  shortcuts:React.ReactNode
  renameTag(from:string,to:string):Promise<void>
  autosaving:boolean; debugMode:boolean; folders:string[]; slots: ToolSlots; entries: Entry[]; counts:[string,number][]; tasks: Task[]; locked: boolean
  open(note: Note | undefined, scope?: string): void; openTask(task: Task): void; create(): void
}) {
  const tr=useText()
  const [editing,setEditing]=useState<{tag:string;value:string}>()
  const candidate=editing && tagName.safeParse(editing.value).data
  const invalid=!candidate ? tr('Use up to 64 letters, numbers, spaces, underscores or hyphens.')
    : candidate!==editing?.tag && counts.some(([name])=>name===candidate) ? tr('A tag with this name already exists.') : ''
  const [search,setSearch] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const searching = search !== undefined
  useEffect(() => {
    if (searching) input.current?.focus()
  }, [searching])
  const close = () => {
    if (search) rememberSearch(root,search)
    setSearch(undefined)
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        setSearch('')
      }
    }
    window.addEventListener('keydown',shortcut)
    return () => window.removeEventListener('keydown',shortcut)
  }, [])
  const paths = sidebarFolders(folders,debugMode)
  const query = search?.trim().toLowerCase()
  const results = !query ? [] : [
    ...entries.filter(e => e.text.includes(query)).slice(0,10).map(({note}) => ({
      label: noteLabel(note,debugMode), Icon: FileText, action: () => open(note), disabled: locked,
    })),
    ...boards.filter(b=>[b.path,...(b.tags??[])].join('\n').toLowerCase().includes(query)).slice(0,10).map(b=>({
      label:b.path, Icon:PencilRuler, action:()=>openDrawing(b.path), disabled:locked,
    })),
    ...tasks.filter(task => (task.project.name+' '+task.trigger.objective).toLowerCase().includes(query)).slice(0,10).map(task => ({
      label: task.project.name+' / '+task.trigger.objective.split('\n')[0], Icon: ListChecks, action: () => openTask(task), disabled: false,
    })),
  ]
  return <>
    {slots.toolbar && createPortal(<>
      <button className="find-anything" onClick={() => setSearch('')} aria-label={tr("Search documents and tasks")}>
        <Search size={15}/><span>{tr("Search documents and tasks…")}</span><kbd>{window.meshwork.platform === 'darwin' ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <button className="icon-button" title={tr("New note")} aria-label={tr("Create document")} data-autosaving={autosaving || undefined} disabled={locked} onClick={create}><SquarePen size={16}/></button>
    </>, slots.toolbar)}
    {slots.sidebar && createPortal(<>
      {shortcuts}
      {!!paths.length && <details open>
        <summary>{tr("Folders")} <ChevronRight size={12}/></summary>
        {paths.map(path => <button key={path} title={path} data-autosaving={autosaving || undefined} disabled={locked} onClick={() => open(undefined,path)}>
          <Folder size={16}/><span>{path.slice(0,-1)}</span>
        </button>)}
      </details>}
      {!!counts.length && <details open>
        <summary>{tr("Tags")} <ChevronRight size={12}/></summary>
        {counts.map(([tag,count]) => editing?.tag===tag ? <div key={tag} className="rename-tag">
          <div><i/><input autoFocus aria-label={tr('Rename tag')} value={editing.value} aria-invalid={!!invalid}
            onFocus={e=>e.currentTarget.select()} onBlur={()=>setEditing(undefined)}
            onChange={e=>setEditing({tag,value:e.target.value})}
            onKeyDown={e=>{
              if (e.nativeEvent.isComposing || e.keyCode===229) return
              if (e.key==='Escape') setEditing(undefined)
              if (e.key==='Enter' && !locked && !invalid && candidate) {
                e.preventDefault()
                setEditing(undefined)
                if (candidate!==tag) void renameTag(tag,candidate)
              }
            }}/><small>{count}</small></div>
          {invalid && <small role="alert">{invalid}</small>}
        </div> : <button key={tag} title={tag+' · '+tr('Double-click to rename')} data-autosaving={autosaving || undefined}
          disabled={locked} onClick={e=>{if (e.detail<2) open(undefined,tag)}}
          onDoubleClick={()=>setEditing({tag,value:tag})}
          onKeyDown={e=>{if (e.key==='F2') setEditing({tag,value:tag})}}>
          <i/><span>{tag}</span><small>{count}</small>
        </button>)}
      </details>}
    </>, slots.sidebar)}
    {searching && <Modal title={tr("Search")} close={close} className="search-dialog">
      <input ref={input} autoComplete="off" type="search" aria-label={tr("Search documents and tasks")} placeholder={tr("Search documents and tasks…")} value={search}
        onChange={e => {
          // The native search clear button empties the field without a deletion inputType.
          if (!e.target.value && !(e.nativeEvent instanceof InputEvent && e.nativeEvent.inputType)) rememberSearch(root,search)
          setSearch(e.target.value)
        }} onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode===229) return
          if (results.length && !results[0].disabled) { results[0].action(); close() }
          else rememberSearch(root,search)
        }}/>
      {!query ? <SearchHistory key={root} root={root} select={term=>{
        setSearch(term)
        input.current?.focus()
      }}/> : <div className="search-results">
        {results.map(({label,Icon,action,disabled},i) => <button key={i} data-autosaving={autosaving || undefined} disabled={disabled} onClick={() => { action(); close() }}>
          <Icon size={16}/><span>{label}</span>
        </button>)}
        {!results.length && <p className="muted">{tr("No matching documents or tasks.")}</p>}
      </div>}
    </Modal>}
  </>
}
