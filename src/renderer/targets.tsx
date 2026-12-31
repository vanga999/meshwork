import { embeddedPath } from '../shared/boards.ts'
import { useText } from './language.ts'
import { lazy, Suspense, useRef, useState } from 'react'
import { FileText, Folder, Link2, Plus, RefreshCw, Trash2, Target as Icon } from 'lucide-react'
import { isAssetFolder, noteLabel, noteTitle, type Note, type Library } from '../shared/library.ts'
import { dayKey } from '../shared/planner.ts'
import { targetView, type TargetFilter, covers, fields, health, needsReview, nextReview, relatedNotes, states, uniqueLinks,
  type SubtargetTrash, type Target, type TargetFields, type TargetLink, type TargetWrite, type ReviewFields } from '../shared/targets.ts'
import { DialogForm, errorMessage } from './forms.tsx'
import './targets.css'

type Trash = (child:Pick<SubtargetTrash,'id'|'revision'|'parentId'>)=>Promise<void>
type Save = (id:string,revision:string|null,edit:TargetWrite['edit'])=>Promise<Target>
type Context = {targets:Target[]; save:Save; open:(id:string)=>void; locked:boolean}
const identity = (l:TargetLink)=>l.kind+':'+l.path
const status = (t:Target)=>t.state==='Active' ? t.reviews.find(r=>!r.historical)?.health ?? 'Not reviewed' : t.state

export function Backlinks({resource,targets,open,save,locked}:Context & {resource:{kind:'note';path:string}}) {
  const tr=useText()
  const [linking,setLinking] = useState(false)
  return <div className="target-row backlinks">
    <button disabled={locked} onClick={()=>setLinking(true)}><Icon size={14}/> {tr('Link note to target')}</button>
    {targets.map(t=>{
      const links=t.links.filter(l=>covers(l,resource.path))
      return links.length>0 && <button key={t.id} title={links.map(l=>l.path).join(', ')} onClick={()=>open(t.id)}>
        {t.title}{links.every(l=>l.kind==='folder')?tr(' · via folder'):''}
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

const NoteEditor=lazy(()=>import('./note-editor.tsx'))

function Criteria({body,change}:{body:string;change?:(text:string)=>void}) {
  const tr=useText()
  const editor=useRef<import('@codemirror/view').EditorView>(null)
  return <div className={change?'docs criteria-edit':'docs criteria-preview'}>
    <Suspense fallback={tr('Loading editor…')}>
      <NoteEditor key={tr.language} editor={editor} body={body} label={tr('Success criteria')} busy={!change}
        change={value=>change?.(value)} save={()=>editor.current?.dom.closest('form')?.requestSubmit()}/>
    </Suspense>
  </div>
}

function Subtargets({target,items,save,trash,open,locked}:{
  target:Target; items:Target[]; save:Save; trash:Trash; open:(id:string)=>void; locked:boolean
}) {
  const tr=useText()
  const input=useRef<HTMLInputElement>(null)
  const [title,setTitle]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function remove(child:Target) {
    if (busy || locked) return
    setBusy(true)
    setError('')
    try { await trash({id:child.id,revision:child.revision,parentId:target.id}) }
    catch(e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  async function write(child?:Target) {
    if (busy || locked || (!child && !title.trim())) return
    setBusy(true)
    setError('')
    try {
      const value:TargetFields=child?{...fields.parse(child),state:child.state==='Achieved'?'Active':'Achieved'}:{
        title:title.trim(),parentId:target.id,horizon:'Short',criteria:'',state:'Active',due:'',next:''
      }
      await save(child?.id??crypto.randomUUID(),child?.revision??null,{kind:'details',value})
      if (!child) {
        setTitle('')
        input.current?.focus()
      }
    } catch(e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  return <section className="subtargets">
    <h3>{tr('Subtargets')} · {items.filter(c=>c.state==='Achieved').length}/{items.length} {tr('achieved')}</h3>
    {items.map(c=><div className="target-row target-child" key={c.id}>
      {(c.state==='Active'||c.state==='Achieved') && <input type="checkbox" aria-label={c.title} disabled={busy||locked}
        checked={c.state==='Achieved'} onChange={()=>void write(c)}/>}
      <button className="target-child-title" onClick={()=>open(c.id)}>{c.title}</button>
      {needsReview(c)?<small className="target-due">{tr('Review due')} · {c.next}</small>:
        (c.state!=='Active'||c.reviews.length>0) && <small>{tr(status(c))}</small>}
      <button className="icon-button" title={tr('Move to Trash')} aria-label={tr('Delete subtarget “{}”',c.title)}
        disabled={busy||locked} onClick={()=>void remove(c)}><Trash2 size={15}/></button>
    </div>)}
    <form className="target-row" onSubmit={e=>{e.preventDefault();void write()}}>
      <input ref={input} aria-label={tr('New subtarget')} placeholder={tr('New subtarget')} value={title}
        disabled={locked} readOnly={busy} maxLength={160} onChange={e=>setTitle(e.target.value)}/>
      <button className="button secondary" disabled={locked||busy||!title.trim()}><Plus size={15}/>{tr('Add subtarget')}</button>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>
}

function Details({target,targets,submit,close}:{
  target?:Target; targets:Target[]; submit:(v:TargetFields)=>Promise<void>; close:()=>void
}) {
  const tr=useText()
  const [v,set] = useState<TargetFields>(()=>target?fields.parse(target):{
    title:'',criteria:'',horizon:'Short',parentId:null,state:'Active',due:'',next:'',
  })
  const children = targets.filter(t=>t.parentId===target?.id)
  return <DialogForm title={target?tr("Edit target"):tr("New target")} action={tr("Save target")} submitDisabled={!v.title.trim()||v.criteria.length>8000} close={close} submit={()=>submit(v)}>
    <label>{tr("Title")}<input autoFocus required maxLength={160} value={v.title} onChange={e=>set({...v,title:e.target.value})}/></label>
    {target && <>
      <label>{tr("Status")}<select value={v.state} onChange={e=>set({...v,state:e.target.value as TargetFields['state']})}>
        {states.map(s=><option key={s} value={s}>{tr(s)}</option>)}</select></label>
      {!children.length && <label>{tr("Parent target")}<select value={v.parentId??''} onChange={e=>set({...v,parentId:e.target.value||null})}>
        <option value="">{tr("Independent")}</option>
        {v.parentId && !targets.some(t=>t.id===v.parentId) && <option disabled value={v.parentId}>{tr("Parent unavailable")}</option>}
        {targets.filter(t=>!t.parentId && t.id!==target.id).map(t=><option key={t.id} value={t.id}>{t.title} · {tr(t.state)}</option>)}
      </select></label>}
    </>}
    <div className="criteria-field"><strong>{tr("Success criteria")}</strong>
      <Criteria body={v.criteria} change={criteria=>set(prev=>({...prev,criteria}))}/>
      {v.criteria.length>8000 && <small role="alert">{tr('Success criteria must be 8,000 characters or fewer.')}</small>}
    </div>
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
  const options:TargetLink[] = [...(recent?[]:library.folders.filter(path=>!isAssetFolder(path)).map(path=>({kind:'folder' as const,path}))),
    ...library.notes.map(n=>({kind:'note' as const,path:n.path})),
    ...(recent ? [] : library.boards.filter(b=>!embeddedPath.test(b.path)).map(b=>({kind:'note' as const,path:b.path})))]
  const known = new Set(options.map(identity))
  const chosen = new Set(links.map(identity))
  return <>
    <input type="search" placeholder={recent?tr("Find evidence notes"):tr("Search documents and folders")} aria-label={tr("Search resources")} value={query} onChange={e=>search(e.target.value)}/>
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
  return <DialogForm title={tr("Related documents and folders")} action={tr("Save links")} close={close} submit={()=>submit(links)}>
    <p>{tr("Folders include subfolders. Removing links keeps the original files and review history.")}</p>
    <Resources library={library} links={links} set={set}/>
  </DialogForm>
}

export function Targets({library,id,select,save,trash,locked,refresh,openNote,openDrawing,error}:{
  library:Library; id?:string; select:(id:string)=>void; save:Save; trash:Trash; locked:boolean; refresh:()=>void;openNote:(n:Note)=>void;openDrawing:(path:string)=>void;error:string
}) {
  const tr=useText()
  const all = library.targets??[]
  const [filter,setFilter]=useState<TargetFilter>()
  const [mode,show]=useState<'new'|'edit'|'links'|'review'>()
  const {list,t,parent,children,group}=targetView(all,id,filter)
  const notes=t?relatedNotes(t.links,library.notes):[]
  const boards=t ? library.boards.filter(b=>!embeddedPath.test(b.path) && t.links.some(l=>covers(l,b.path))) : []
  const availableNotes=new Set([...notes,...boards].map(n=>n.path))
  const direct=new Set(t?.links.filter(l=>l.kind==='note').map(l=>l.path))
  function go(x:Target) { select(x.id); setFilter(undefined) }
  const close=()=>show(undefined)
  const creating=mode==='new'
  async function submit(edit:TargetWrite['edit']) {
    const saved=await save(creating?crypto.randomUUID():t.id,creating?null:t.revision,edit)
    go(saved)
    close()
  }
  return <div className="task-layout targets">
    <section className="docs-index">
      <div className="target-row"><h2>{tr("Targets")}</h2><button className="icon-button" title={tr("Refresh targets")} disabled={locked} onClick={refresh}><RefreshCw size={15}/></button>
        <button className="button primary" disabled={locked} onClick={()=>show('new')}><Plus size={15}/>{tr("New target")}</button></div>
      <select aria-label={tr("Filter targets")} value={group} onChange={e=>setFilter(e.target.value as TargetFilter)}>
        <option value="Active">{tr("Active")}</option><option value="Due">{tr("Review due")}</option><option value="Paused">{tr("Paused")}</option><option value="Archive">{tr("Archive")}</option>
      </select>
      {error && <p role="alert">{error}</p>}
      {!!library.skipped.length && <small>{tr("Some files are unavailable. Check Documents for details.")}</small>}
      <div className="docs-results">{list.map(x=><button key={x.id} className={(parent??t)===x?'current':''} onClick={()=>select(x.id)}>
        <b title={x.title}>{x.title}</b>
        {x.state==='Active' && x.next && <small className={needsReview(x)?'target-due':''}>{tr("Review")} {needsReview(x)?tr('due '):''}· {x.next}</small>}
      </button>)}</div>
    </section>
    {t?<section key={t.id} className="docs-pane target-detail">
      <div className="target-row"><small>{tr(t.state)}</small>
        {parent?<button className="target-link" onClick={()=>select(parent.id)}>↑ {parent.title}</button>:t.parentId && <small>{tr("Parent unavailable")}</small>}
        <button className="button secondary" disabled={locked} onClick={()=>show('edit')}>{tr("Edit")}</button>
        <button className="button primary" disabled={locked} onClick={()=>show('review')}>{tr("Write review")}</button>
      </div>
      <h1>{t.title}</h1>
      {(t.criteria||t.due||t.next||t.reviews.length>0) && <div className="target-criteria">
        {t.criteria && <><small>{tr("Success criteria")}</small><Criteria body={t.criteria}/></>}
        {(t.due||t.next||t.reviews.length>0) && <div className="target-row">
          {!!t.reviews.length && <strong>{tr(status(t))}</strong>}
          {t.due && <small>{tr("Target date ·")} {t.due}</small>}
          {t.next && <small className={needsReview(t)?'target-due':''}>{tr("Next review ·")} {t.state==='Active'?t.next:tr("Off")}</small>}
        </div>}
      </div>}
      {!t.parentId && <Subtargets target={t} items={children} save={save} trash={trash} open={select} locked={locked}/>}
      <div className="target-row"><h3>{tr("Related documents ·")} {notes.length + boards.length}</h3>
        <button className="button secondary" disabled={locked} onClick={()=>show('links')}><Link2 size={15}/>{tr("Manage links")}</button></div>
      {t.links.filter(l=>l.kind==='folder'||!availableNotes.has(l.path)).map(l=>
        <small key={identity(l)}>{l.kind==='folder'?tr("Folder ·")+' ':''}{l.path}{l.kind==='folder' && library.folders.includes(l.path)?tr(' · includes subfolders'):tr(' · unavailable')}</small>)}
      {boards.map(b=><div className="target-row" key={b.path}>
        <button className="target-link" disabled={locked} onClick={()=>openDrawing(b.path)}>{b.path}</button>
        <small>{tr("Drawing ·")} {direct.has(b.path)?tr("Direct"):tr("Via folder")}</small>
      </div>)}
      {!!notes.length && <details open={notes.length<=4}><summary>{tr("Notes by last update")}</summary>
        {notes.map(n=><div className="target-row" key={n.path}><button className="target-link" disabled={locked} onClick={()=>openNote(n)}>{noteLabel(n)}</button>
          <small>{dayKey(new Date(n.modified))} · {direct.has(n.path)?tr("Direct"):tr("Via folder")}</small></div>)}
      </details>}
      {!!t.reviews.length && <h3>{tr("Review history ·")} {t.reviews.length}</h3>}
      {t.reviews.map(r=><div className="target-entry" key={r.id}>
        <strong>{r.day}{r.historical && tr(' · Historical')} · {tr(r.health)} {r.stage && '· '+r.stage}</strong><p>{r.summary}</p>
        {r.obstacle && <p>{tr("Obstacles ·")} {r.obstacle}</p>}{r.action && <p>{tr("Next step ·")} {r.action}</p>}
        {r.evidence.map(e=>{
          const n=library.notes.find(n=>n.path===e.path)
          return <button key={e.originalPath} title={e.originalPath} className="target-link" disabled={!n||locked} onClick={()=>n&&openNote(n)}>↗ {e.title}{!n?tr(' · unavailable'):''}</button>
        })}
        <details><summary>{tr("At review")}</summary>{r.criteria||tr('No criteria')} · {tr("Target date")} {r.due||tr('Unset')} · {tr("Next review")} {r.next||tr('Unset')}</details>
      </div>)}
    </section>:<div className="empty-state"><Icon size={30}/><h2>{all.length?tr("No targets in this view"):tr("Create your first target")}</h2></div>}
    {(creating||mode==='edit') && <Details target={creating?undefined:t} targets={all} close={close} submit={value=>submit({kind:'details',value})}/>}
    {mode==='links' && <Links target={t} library={library} close={close} submit={value=>submit({kind:'links',value})}/>}
    {mode==='review' && <WriteReview target={t} library={library} close={close} submit={value=>submit({kind:'review',value})}/>}
  </div>
}
