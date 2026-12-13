import { useText } from './language.ts'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { ChevronRight, FileText, Folder, ListChecks, Search, SquarePen } from 'lucide-react'
import { sidebarFolders, noteFolder, noteLabel, type Note } from '../shared/library.ts'
import type { Task } from '../shared/workflow.ts'
import { Modal } from './forms.tsx'

export type ToolSlots = { toolbar: HTMLElement | null; sidebar: HTMLElement | null; librarySettings: HTMLElement | null }
type Entry = { note: Note; text: string; tags: string[] }

export function LibraryTools({ debugMode, folders, slots, entries, tasks, locked, open, openTask, create }: {
  debugMode:boolean; folders:string[]; slots: ToolSlots; entries: Entry[]; tasks: Task[]; locked: boolean
  open(note: Note | undefined, scope?: string): void; openTask(task: Task): void; create(): void
}) {
  const tr=useText()
  const [search,setSearch] = useState<string>()
  const close = () => setSearch(undefined)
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
  const folderEntries = new Map<string,Note | undefined>(sidebarFolders(folders,debugMode).map(f => [f,undefined]))
  const tags = new Map<string,Note>()
  for (const entry of entries) {
    let path = noteFolder(entry.note.path)
    while (path && !folderEntries.get(path)) {
      if (folderEntries.has(path)) folderEntries.set(path,entry.note)
      path = path.slice(0,path.lastIndexOf('/',path.length-2)+1)
    }
    for (const tag of entry.tags) if (!tags.has(tag)) tags.set(tag,entry.note)
  }
  const query = search?.trim().toLowerCase()
  const results = search === undefined ? [] : [
    ...entries.filter(e => !query || e.text.includes(query)).slice(0,10).map(({note}) => ({
      label: noteLabel(note,debugMode), Icon: FileText, action: () => open(note), disabled: locked,
    })),
    ...tasks.filter(task => !query || (task.project.name+' '+task.trigger.objective).toLowerCase().includes(query)).slice(0,10).map(task => ({
      label: task.project.name+' / '+task.trigger.objective.split('\n')[0], Icon: ListChecks, action: () => openTask(task), disabled: false,
    })),
  ]
  return <>
    {slots.toolbar && createPortal(<>
      <button className="find-anything" onClick={() => setSearch('')} aria-label={tr("Search notes and tasks")}>
        <Search size={15}/><span>{tr("Search notes and tasks…")}</span><kbd>{window.meshwork.platform === 'darwin' ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <button className="icon-button" title={tr("New note")} aria-label={tr("Create document")} disabled={locked} onClick={create}><SquarePen size={16}/></button>
    </>, slots.toolbar)}
    {slots.sidebar && createPortal(<>
      {[folderEntries,tags].map((items,i) => items.size > 0 && <details open key={i}>
        <summary>{i ? tr("Tags") : tr("Folders")} <ChevronRight size={12}/></summary>
        {Array.from(items,([key,note]) => <button key={key} title={key} disabled={locked} onClick={() => open(note,key)}>
          {i ? <i/> : <Folder size={16}/>}<span>{i ? key.slice(1) : key.slice(0,-1)}</span>
        </button>)}
      </details>)}
    </>, slots.sidebar)}
    {search !== undefined && <Modal title={tr("Search")} close={close} className="search-dialog">
      <input autoFocus type="search" aria-label={tr("Search notes and tasks")} placeholder={tr("Search notes and tasks…")} value={search}
        onChange={e => setSearch(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && results.length && !results[0].disabled) { results[0].action(); close() }
        }}/>
      <div>{results.map(({label,Icon,action,disabled},i) => <button key={i} disabled={disabled} onClick={() => { action(); close() }}>
        <Icon size={16}/><span>{label}</span>
      </button>)}
      {!results.length && <p className="muted">{tr("No matching notes or tasks.")}</p>}</div>
    </Modal>}
  </>
}
