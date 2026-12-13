import { useText } from './language.ts'
import { useState } from 'react'
import { FileText, Folder, Link2, Plus, RefreshCw, Target as Icon } from 'lucide-react'
import { noteLabel, noteTitle, type Note, type Library } from '../shared/library.ts'
import { dayKey } from '../shared/planner.ts'
import { archived, covers, fields, health, needsReview, nextReview, relatedNotes, states, uniqueLinks,
  type Target, type TargetFields, type TargetLink, type TargetWrite, type ReviewFields } from '../shared/targets.ts'
import { DialogForm } from './forms.tsx'
import './targets.css'

type Save = (id:string,revision:string|null,edit:TargetWrite['edit'])=>Promise<Target>
type Context = {targets:Target[]; save:Save; open:(id:string)=>void; locked:boolean}
const identity = (l:TargetLink)=>l.kind+':'+l.path
const status = (t:Target)=>t.state==='Active' ? t.reviews.find(r=>!r.historical)?.health ?? 'Not reviewed' : t.state

export function Backlinks({resource,targets,open,save,locked}:Context & {resource:TargetLink}) {
  const tr=useText()
  const [linking,setLinking] = useState(false)
  return <div className="target-row backlinks">
    <button disabled={locked} onClick={()=>setLinking(true)}><Icon size={14}/> {tr(resource.kind==='folder'?'Link folder to target':'Link note to target')}</button>
    {targets.map(t=>{
      const links=t.links.filter(l=>identity(l)===identity(resource) || resource.kind==='note' && covers(l,resource.path))
      return links.length>0 && <button key={t.id} title={links.map(l=>l.path).join(', ')} onClick={()=>open(t.id)}>
        {t.title}{links.every(l=>l.kind==='folder') && resource.kind==='note'?tr(' · via folder'):''}
      </button>
    })}
    {linking && <LinkTargetDialog resource={resource} targets={targets} save={save} close={()=>setLinking(false)}/>}
  </div>
}

export function LinkTargetDialog({resource,targets,save,close}:{
  resource:TargetLink; targets:Target[]; save:Save; close():void
}) {
  const tr=useText()
  const [selected,setSelected] = useState('')
  const available = targets.filter(t=>!t.links.some(l=>identity(l)===identity(resource)))
  const target = available.find(t=>t.id===selected) ?? available[0]
  return <DialogForm title={tr("Link to target")} action={tr("Link")} close={close} submitDisabled={!target} submit={async()=>{
      await save(target.id,target.revision,{kind:'links',value:[...target.links,resource]})
      close()
    }}>
      <p>{resource.path}</p>
      {target ? <select aria-label={tr("Target")} value={target.id} onChange={e=>setSelected(e.target.value)}>
        {available.map(t=><option key={t.id} value={t.id}>{t.title} · {tr(t.state)}</option>)}
      </select> : <p>{targets.length?tr("Already linked to all targets."):tr("Create a target in Targets first.")}</p>}
    </DialogForm>

}

function Details({target,parent,targets,submit,close}:{
  target?:Target; parent?:string; targets:Target[]; submit:(v:TargetFields)=>Promise<void>; close:()=>void
}) {
  const tr=useText()
  const [v,set] = useState<TargetFields>(()=>target?fields.parse(target):{
    title:'',criteria:'',horizon:'Short',parentId:parent??null,state:'Active',due:'',next:nextReview('Short'),
  })
  const children = targets.filter(t=>t.parentId===target?.id)
  return <DialogForm title={target?tr("Edit target"):tr("New target")} action={tr("Save target")} submitDisabled={!v.title.trim()} close={close} submit={()=>submit(v)}>
    <label>{tr("Title")}<input autoFocus required maxLength={160} value={v.title} onChange={e=>set({...v,title:e.target.value})}/></label>
    <div className="target-fields">
      <label>{tr("Horizon")}<select value={v.horizon} disabled={!!children.length} onChange={e=>{
        const horizon=e.target.value as TargetFields['horizon']
        set({...v,horizon,parentId:null,next:!target && v.next===nextReview(v.horizon)?nextReview(horizon):v.next})
      }}><option value="Short">{tr("Short-term")}</option><option value="Long">{tr("Long-term")}</option></select></label>
      <label>{tr("Status")}<select value={v.state} onChange={e=>set({...v,state:e.target.value as TargetFields['state']})}>
        {states.map(s=><option key={s} value={s}>{tr(s)}</option>)}</select></label>
    </div>
    {v.horizon==='Short' && <label>{tr("Long-term target")}<select value={v.parentId??''} onChange={e=>set({...v,parentId:e.target.value||null})}>
      <option value="">{tr("Independent")}</option>
      {targets.filter(t=>t.horizon==='Long' && t.id!==target?.id).map(t=><option key={t.id} value={t.id}>{t.title} · {tr(t.state)}</option>)}
    </select></label>}
    <label>{tr("Success criteria")}<textarea rows={3} maxLength={8000} value={v.criteria} onChange={e=>set({...v,criteria:e.target.value})} placeholder={tr("What would count as success?")}/></label>
    <div className="target-fields">
      <label>{tr("Target date")}<input type="date" value={v.due} onChange={e=>set({...v,due:e.target.value})}/></label>
      <label>{tr("Next review")}<input type="date" value={v.next} onChange={e=>set({...v,next:e.target.value})}/></label>
    </div>
    {v.state!=='Active' && <small>{tr("Reminders are off for this target.")} {children.some(c=>c.state==='Active')?tr("Active children keep their own reminders."):''}</small>}
  </DialogForm>
}

function Resources({library,links,set,recent}:{library:Library; links:TargetLink[];set:(links:TargetLink[])=>void;recent?:Set<string>}) {
  const tr=useText()
  const [query,search]=useState('')
  const labels = new Map(library.notes.map(n=>[n.path,noteLabel(n)]))
  const options:TargetLink[] = [...(recent?[]:library.folders.map(path=>({kind:'folder' as const,path}))),
    ...library.notes.map(n=>({kind:'note' as const,path:n.path}))]
  const known = new Set(options.map(identity))
  const chosen = new Set(links.map(identity))
  return <>
    <input type="search" placeholder={recent?tr("Find evidence notes"):tr("Search notes and folders")} aria-label={tr("Search resources")} value={query} onChange={e=>search(e.target.value)}/>
    <div className="target-options">
      {uniqueLinks([...links,...options]).filter(l=>(l.path+' '+(labels.get(l.path)??'')).toLowerCase().includes(query.trim().toLowerCase())).map(l=>
        <label className="checkbox-label" key={identity(l)} title={l.path}>
          <input type="checkbox" checked={chosen.has(identity(l))} onChange={e=>set(e.target.checked?[...links,l]:links.filter(x=>identity(x)!==identity(l)))}/>
          {l.kind==='folder'?<Folder size={15}/>:<FileText size={15}/>}
          {labels.get(l.path)??l.path}{recent?.has(l.path) && <small>{tr("Recent · linked")}</small>}{!known.has(identity(l))?tr(' · unavailable'):''}
        </label>)}
      {!options.length && !links.length && <small>{tr("No documents available.")}</small>}
    </div>
  </>
}

function WriteReview({target,library,submit,close}:{target:Target;library:Library;submit:(v:ReviewFields)=>Promise<void>;close:()=>void}) {
  const tr=useText()
  const previous = target.reviews.find(r=>!r.historical)
  const [v,set]=useState<ReviewFields>({day:dayKey(),stage:'',health:previous?.health??'On track',
    summary:'',obstacle:'',action:'',next:nextReview(target.horizon),evidence:[]})
  const [links,choose]=useState<TargetLink[]>([])
  const notes=relatedNotes(target.links,library.notes)
  const recent=notes.filter(n=>!previous || n.modified>Date.parse(previous.created))
  const recentPaths=new Set(recent.map(n=>n.path))
  return <DialogForm title={tr("Write review")} action={tr("Save review")} close={close} submitDisabled={!v.summary.trim()} submit={()=>submit({...v,
    next:v.day===dayKey()?v.next:'',
    evidence:links.map(({path})=>({path,originalPath:path,title:noteTitle(library.notes.find(n=>n.path===path)!)}))})}>
    <strong>{target.title}</strong>
    {previous?.action && <p className="muted">{tr("Previous commitment ·")} {previous.action}</p>}
    <div className="target-fields">
      <label>{tr("Review date")}<input required type="date" max={dayKey()} value={v.day} onChange={e=>set({...v,day:e.target.value})}/></label>
      <label>{tr("Health")}<select value={v.health} onChange={e=>set({...v,health:e.target.value as ReviewFields['health']})}>
        {health.map(h=><option key={h} value={h}>{tr(h)}</option>)}</select></label>
    </div>
    <label>{tr("Stage")}<input maxLength={160} value={v.stage} onChange={e=>set({...v,stage:e.target.value})}/></label>
    <label>{tr("Results and conclusions")}<textarea required rows={3} maxLength={16000} value={v.summary} onChange={e=>set({...v,summary:e.target.value})}/></label>
    <label>{tr("Obstacles")}<textarea rows={2} maxLength={8000} value={v.obstacle} onChange={e=>set({...v,obstacle:e.target.value})}/></label>
    <label>{tr("Next step")}<textarea rows={2} maxLength={8000} value={v.action} onChange={e=>set({...v,action:e.target.value})}/></label>
    {v.day===dayKey()?<label>{tr("Next review")}<input type="date" value={v.next} onChange={e=>set({...v,next:e.target.value})}/></label>:<small>{tr("Historical reviews keep your current reminder.")}</small>}
    <details open={!!recent.length}><summary>{tr("Evidence ·")} {links.length} {tr('selected')} · {recent.length} {tr("recent linked notes")}</summary>
      <Resources library={{...library,notes:[...recent,...library.notes.filter(n=>!recentPaths.has(n.path))]}} links={links} set={choose} recent={recentPaths}/>
    </details>
  </DialogForm>
}

function Links({target,library,close,submit}:{target:Target;library:Library;close:()=>void;submit:(v:TargetLink[])=>Promise<void>}) {
  const tr=useText()
  const [links,set]=useState(target.links)
  return <DialogForm title={tr("Related notes and folders")} action={tr("Save links")} close={close} submit={()=>submit(links)}>
    <p>{tr("Folders include subfolders. Removing links keeps the original files and review history.")}</p>
    <Resources library={library} links={links} set={set}/>
  </DialogForm>
}

type Filter = 'Active'|'Due'|'Short'|'Long'|'Paused'|'Archive'
function group(t?:Target):Filter { return t && archived(t)?'Archive':t?.state==='Paused'?'Paused':'Active' }
export function Targets({library,id,select,save,locked,refresh,openNote,error}:{
  library:Library; id?:string; select:(id:string)=>void; save:Save; locked:boolean; refresh:()=>void;openNote:(n:Note)=>void;error:string
}) {
  const tr=useText()
  const all = library.targets??[]
  const [filter,setFilter]=useState<Filter>(()=>group(all.find(t=>t.id===id)))
  const [mode,show]=useState<'new'|'child'|'edit'|'links'|'review'>()
  const list=all.filter(t=>filter==='Due'?needsReview(t):filter==='Short'||filter==='Long'?t.horizon===filter && t.state==='Active':group(t)===filter)
    .sort((a,b)=>(a.next||'z').localeCompare(b.next||'z')||b.updated.localeCompare(a.updated))
  const t=list.find(x=>x.id===id)??list[0]
  const parent=all.find(x=>x.id===t?.parentId)
  const children=all.filter(x=>x.parentId===t?.id)
  const notes=t?relatedNotes(t.links,library.notes):[]
  const availableNotes=new Set(notes.map(n=>n.path))
  const direct=new Set(t?.links.filter(l=>l.kind==='note').map(l=>l.path))
  function go(x:Target) { select(x.id); setFilter(group(x)) }
  const close=()=>show(undefined)
  const creating=mode==='new'||mode==='child'
  async function submit(edit:TargetWrite['edit']) {
    const saved=await save(creating?crypto.randomUUID():t.id,creating?null:t.revision,edit)
    go(saved)
    close()
  }
  return <div className="task-layout targets">
    <section className="docs-index">
      <div className="target-row"><h2>{tr("Targets")}</h2><button className="icon-button" title={tr("Refresh targets")} disabled={locked} onClick={refresh}><RefreshCw size={15}/></button>
        <button className="button primary" disabled={locked} onClick={()=>show('new')}><Plus size={15}/>{tr("New target")}</button></div>
      <select aria-label={tr("Filter targets")} value={filter} onChange={e=>setFilter(e.target.value as Filter)}>
        <option value="Active">{tr("Active")}</option><option value="Due">{tr("Review due")}</option><option value="Short">{tr("Short-term")}</option><option value="Long">{tr("Long-term")}</option><option value="Paused">{tr("Paused")}</option><option value="Archive">{tr("Archive")}</option>
      </select>
      {error && <p role="alert">{error}</p>}
      {!!library.skipped.length && <small>{tr("Some files are unavailable. Check Documents for details.")}</small>}
      <div className="docs-results">{list.map(x=><button key={x.id} className={t===x?'current':''} onClick={()=>select(x.id)}>
        <small>{tr(x.horizon+'-term')} · {tr(status(x))}</small><b title={x.title}>{x.title}</b>
        {x.state==='Active' && x.next && <small className={needsReview(x)?'target-due':''}>{tr("Review")} {needsReview(x)?tr('due '):''}· {x.next}</small>}
      </button>)}</div>
    </section>
    {t?<section key={t.id} className="docs-pane target-detail">
      <div className="target-row"><small>{tr(t.horizon+'-term')} · {tr(t.state)}</small>
        {parent?<button className="target-link" onClick={()=>go(parent)}>↑ {parent.title}</button>:t.parentId && <small>{tr("Parent unavailable")}</small>}
        <button className="button secondary" disabled={locked} onClick={()=>show('edit')}>{tr("Edit")}</button>
        <button className="button primary" disabled={locked} onClick={()=>show('review')}>{tr("Write review")}</button>
      </div>
      <h1>{t.title}</h1>
      <div className="target-criteria"><small>{tr("Success criteria")}</small><p>{t.criteria||tr('No criteria yet')}</p>
        <div className="target-row"><strong>{tr(status(t))}</strong><small>{tr("Target date ·")} {t.due||tr('Unset')}</small>
          <small className={needsReview(t)?'target-due':''}>{tr("Next review ·")} {t.state==='Active'?t.next||tr('Unset'):tr("Off")}</small></div>
      </div>
      {t.horizon==='Long' && <>
        <div className="target-row"><h3>{tr("Short-term targets ·")} {children.filter(c=>c.state==='Achieved').length}/{children.length} {tr('achieved')}</h3>
          <button className="button secondary" disabled={locked} onClick={()=>show('child')}>{tr('+ Add target')}</button></div>
        {children.map(c=><button className="target-child" key={c.id} onClick={()=>go(c)}>
          <strong>{c.title}</strong> · {tr(status(c))}<br/><small>{c.reviews[0]?.day} {c.reviews[0]?.summary}</small></button>)}
      </>}
      <div className="target-row"><h3>{tr("Related notes ·")} {notes.length}</h3>
        <button className="button secondary" disabled={locked} onClick={()=>show('links')}><Link2 size={15}/>{tr("Manage links")}</button></div>
      {t.links.filter(l=>l.kind==='folder'||!availableNotes.has(l.path)).map(l=>
        <small key={identity(l)}>{l.kind==='folder'?tr("Folder ·")+' ':''}{l.path}{l.kind==='folder' && library.folders.includes(l.path)?tr(' · includes subfolders'):tr(' · unavailable')}</small>)}
      <details open={notes.length>0 && notes.length<=4}><summary>{tr("Notes by last update")}</summary>
        {notes.map(n=><div className="target-row" key={n.path}><button className="target-link" disabled={locked} onClick={()=>openNote(n)}>{noteLabel(n)}</button>
          <small>{dayKey(new Date(n.modified))} · {direct.has(n.path)?tr("Direct"):tr("Via folder")}</small></div>)}
      </details>
      <h3>{tr("Review history ·")} {t.reviews.length}</h3>
      {!t.reviews.length && <p className="muted">{tr("Write your first review to record results and decide what comes next.")}</p>}
      {t.reviews.map(r=><div className="target-entry" key={r.id}>
        <strong>{r.day}{r.historical && tr(' · Historical')} · {tr(r.health)} {r.stage && '· '+r.stage}</strong><p>{r.summary}</p>
        {r.obstacle && <p>{tr("Obstacles ·")} {r.obstacle}</p>}{r.action && <p>{tr("Next step ·")} {r.action}</p>}
        {r.evidence.map(e=>{
          const n=library.notes.find(n=>n.path===e.path)
          return <button key={e.originalPath} title={e.originalPath} className="target-link" disabled={!n||locked} onClick={()=>n&&openNote(n)}>↗ {e.title}{!n?tr(' · unavailable'):''}</button>
        })}
        <details><summary>{tr("At review")}</summary>{r.criteria||tr('No criteria')} · {tr("Target date")} {r.due||tr('Unset')} · {tr("Next review")} {r.next||tr('Unset')}</details>
      </div>)}
      {!!t.changes.length && <details><summary>{tr("Change history")}</summary>{t.changes.map((change,i)=><div key={i}>
        <small>{new Date(change.at).toLocaleString(tr.language)}</small>
        {(Object.keys(change.before) as (keyof TargetFields)[]).filter(k=>change.before[k]!==change.after[k]).map(k=>
          <p key={k}>{k} · {change.before[k]||'—'} → {change.after[k]||'—'}</p>)}
      </div>)}</details>}
    </section>:<div className="empty-state"><Icon size={30}/><h2>{all.length?tr("No targets in this view"):tr("Create your first target")}</h2></div>}
    {(creating||mode==='edit') && <Details target={creating?undefined:t} parent={mode==='child'?t.id:undefined} targets={all} close={close} submit={value=>submit({kind:'details',value})}/>}
    {mode==='links' && <Links target={t} library={library} close={close} submit={value=>submit({kind:'links',value})}/>}
    {mode==='review' && <WriteReview target={t} library={library} close={close} submit={value=>submit({kind:'review',value})}/>}
  </div>
}
