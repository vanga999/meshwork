import { useMemo, useState } from 'react'
import { ChevronRight, FileText, SmilePlus, Star } from 'lucide-react'
import { noteTitle, noteLabel, recentNotes, type Note } from '../shared/library.ts'
import { favoriteNotes, icons, limits, type Preferences } from './note-preferences.ts'
import { useText } from './language.ts'

type Settings = {prefs:Preferences; save(next:Preferences):void}

export function SidebarLimits({prefs,save}:Settings) {
  const tr=useText()
  function field(key:'favoriteLimit'|'recentLimit',label:string) {
    return <label>{label}
      <select value={prefs[key]} onChange={e=>save({...prefs,[key]:Number(e.target.value)})}>
        {limits.map(n=><option key={n}>{n}</option>)}
      </select>
    </label>
  }
  return <fieldset className="sidebar-limits">
    <legend>{tr('Sidebar note limits')}</legend>
    {field('favoriteLimit',tr('Favorites'))}
    {field('recentLimit',tr('Recent'))}
    <small className="muted">{tr('Changes apply immediately to this library on this device.')}</small>
  </fieldset>
}

export function NoteShortcuts({notes,prefs,current,locked,open,debugMode}:{
  prefs:Preferences
  notes:Note[]; current?:string; locked:boolean; open(note:Note):void; debugMode:boolean
}) {
  const tr=useText()
  const [collapsed,setCollapsed]=useState(()=>({
    favoriteLimit:localStorage.getItem('meshwork.favorites-collapsed')==='true',
    recentLimit:localStorage.getItem('meshwork.recent-collapsed')==='true',
  }))
  const recent=useMemo(()=>recentNotes(notes,prefs.recentLimit),[notes,prefs.recentLimit])
  const favorites=useMemo(()=>favoriteNotes(notes,prefs),[notes,prefs])
  function group(label:string,key:'favoriteLimit'|'recentLimit',items:Note[]) {
    return <div className="note-shortcuts">
      <details open={!collapsed[key]} onToggle={event=>{
        const closed=!event.currentTarget.open
        if (closed===collapsed[key]) return
        setCollapsed(prev=>({...prev,[key]:closed}))
        localStorage.setItem(key==='favoriteLimit'?'meshwork.favorites-collapsed':'meshwork.recent-collapsed',String(closed))
      }}>
        <summary>{label}<ChevronRight size={12}/></summary>
        {items.map(n=><button key={n.path} title={noteLabel(n,debugMode)} disabled={locked}
          aria-current={current===n.path ? 'page' : undefined} onClick={()=>open(n)}>
          {prefs.icons[n.path] ? <span className="shortcut-icon" aria-hidden>{prefs.icons[n.path]}</span> :
            key==='favoriteLimit' ? <Star size={16} className="favorite-star"/> : <FileText size={16}/>}
          <span>{noteTitle(n,debugMode)}</span>
        </button>)}
        {!items.length && <small>{tr('Star a note to add it here.')}</small>}
      </details>
    </div>
  }
  return <>
    {group(tr('Favorites'),'favoriteLimit',favorites)}
    {!!recent.length && group(tr('Recent'),'recentLimit',recent)}
  </>
}

export function NoteDecoration({path,prefs,save,disabled,children}:Settings & {
  path:string; disabled:boolean; children:React.ReactNode
}) {
  const tr=useText()
  const icon=prefs.icons[path]
  const pick=icon ? tr('Change note icon') : tr('Add note icon')
  function choose(button:HTMLButtonElement,value?:typeof icons[number]) {
    button.closest<HTMLElement>('#note-icons')?.hidePopover()
    const next={...prefs.icons}
    if (value) next[path]=value
    else delete next[path]
    save({...prefs,icons:next})
  }
  return <div className="note-heading">
    <button className="icon-button note-emoji" disabled={disabled} title={pick} aria-label={pick}
      popoverTarget="note-icons">{icon ?? <SmilePlus size={21}/>}</button>
    <div id="note-icons" popover="auto">
      <div className="note-icon-grid">
        {icons.map(value=><button className="icon-button" key={value} aria-pressed={icon===value}
          onClick={e=>choose(e.currentTarget,value)}>{value}</button>)}
      </div>
      {icon && <button className="icon-button clear-icon" onClick={e=>choose(e.currentTarget)}>{tr('Remove icon')}</button>}
    </div>
    {children}
  </div>
}

export function FavoriteButton({path,prefs,save,disabled}:Settings & {path:string; disabled:boolean}) {
  const tr=useText()
  const starred=prefs.favorites.includes(path)
  const label=starred ? tr('Remove from favorites') : tr('Add to favorites')
  return <button type="button" className="icon-button" disabled={disabled} title={label} aria-label={label} aria-pressed={starred}
    onClick={()=>save({...prefs,favorites:starred ? prefs.favorites.filter(p=>p!==path) : [path,...prefs.favorites]})}>
    <Star size={18} className={starred?'favorite-star':undefined}/>
  </button>
}
