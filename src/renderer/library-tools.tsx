import { useText } from './language.ts'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { ChevronRight, FileText, Folder, ListChecks, Search, SquarePen } from 'lucide-react'
import { sidebarFolders, noteLabel, type Note } from '../shared/library.ts'
import type { Task } from '../shared/workflow.ts'
import { Modal } from './forms.tsx'

export type ToolSlots = { toolbar: HTMLElement | null; sidebar: HTMLElement | null; librarySettings: HTMLElement | null }
type Entry = { note: Note; text: string }

export function LibraryTools({ autosaving, debugMode, folders, slots, entries, counts, tasks, locked, open, openTask, create }: {
  autosaving:boolean; debugMode:boolean; folders:string[]; slots: ToolSlots; entries: Entry[]; counts:[string,number][]; tasks: Task[]; locked: boolean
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
  const paths = sidebarFolders(folders,debugMode)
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
      <button className="icon-button" title={tr("New note")} aria-label={tr("Create document")} data-autosaving={autosaving || undefined} disabled={locked} onClick={create}><SquarePen size={16}/></button>
    </>, slots.toolbar)}
    {slots.sidebar && createPortal(<>
      {!!paths.length && <details open>
        <summary>{tr("Folders")} <ChevronRight size={12}/></summary>
        {paths.map(path => <button key={path} title={path} data-autosaving={autosaving || undefined} disabled={locked} onClick={() => open(undefined,path)}>
          <Folder size={16}/><span>{path.slice(0,-1)}</span>
        </button>)}
      </details>}
      {!!counts.length && <details open>
        <summary>{tr("Tags")} <ChevronRight size={12}/></summary>
        {counts.map(([tag,count]) => <button key={tag} title={tag} data-autosaving={autosaving || undefined} disabled={locked} onClick={() => open(undefined,tag)}>
          <i/><span>{tag}</span><small>{count}</small>
        </button>)}
      </details>}
    </>, slots.sidebar)}
    {search !== undefined && <Modal title={tr("Search")} close={close} className="search-dialog">
      <input autoFocus type="search" aria-label={tr("Search notes and tasks")} placeholder={tr("Search notes and tasks…")} value={search}
        onChange={e => setSearch(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && results.length && !results[0].disabled) { results[0].action(); close() }
        }}/>
      <div>{results.map(({label,Icon,action,disabled},i) => <button key={i} data-autosaving={autosaving || undefined} disabled={disabled} onClick={() => { action(); close() }}>
        <Icon size={16}/><span>{label}</span>
      </button>)}
      {!results.length && <p className="muted">{tr("No matching notes or tasks.")}</p>}</div>
    </Modal>}
  </>
}
