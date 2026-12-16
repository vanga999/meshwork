import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CalendarDays, ChevronUp, PanelsTopLeft, SquarePen, X } from 'lucide-react'
import { dayKey } from '../shared/planner.ts'
import { nextEvent, todayActions } from '../shared/notch.ts'
import { toggleAction, type Library, type NoteWrite } from '../shared/library.ts'
import { loadAppleSelection } from './apple-settings.tsx'
import { useAgenda } from './apple-agenda.tsx'
import { LanguageContext, savedLanguage, useText } from './language.ts'
import { errorMessage } from './forms.tsx'
import { draftImages, quickImage, type QuickImage } from './quick-images.ts'
import { saveImages } from './note-paste.ts'
import './notch.css'

export function Notch() {
  const [visible,setVisible]=useState(false)
  useEffect(()=>{
    const off=window.meshwork.onNotchVisible(setVisible)
    void window.meshwork.notch('ready')
    return off
  },[])
  return visible && <LanguageContext.Provider value={savedLanguage()}><TodayPanel/></LanguageContext.Provider>
}

function TodayPanel() {
  const tr=useText()
  const [now,setNow]=useState(()=>new Date())
  const [library,setLibrary]=useState<Library>()
  const [error,setError]=useState('')
  const [editing,setEditing]=useState(false)
  const [busy,setBusy]=useState(false)
  const [saved,setSaved]=useState(false)
  const [draft,setDraft]=useState('')
  const [images,setImages]=useState<QuickImage[]>([])
  const editor=useRef<HTMLTextAreaElement>(null)
  const strip=useRef<HTMLDivElement>(null)
  const hasContent=!!draft.trim() || images.length>0
  const day=dayKey(now)
  const time=now.toTimeString().slice(0,5)
  const agenda=useAgenda('events',loadAppleSelection().events,day,1,Math.floor(now.getTime()/60000))
  const event=nextEvent(agenda?.entries ?? [],day,time)
  const start=event?.start ?? event?.time.slice(0,5)
  const minutes=start && /^\d\d:\d\d$/.test(start)
    ? Number(start.slice(0,2))*60+Number(start.slice(3))-now.getHours()*60-now.getMinutes() : undefined
  const tasks=useMemo(()=>todayActions(library?.notes ?? [],day),[library,day])
  const draftKey='meshwork.notch.draft:'+library?.root

  useEffect(()=>{
    let active=true
    const timer=setInterval(()=>setNow(new Date()),15000)
    window.meshwork.loadLibrary().then(async data=>{
      const attachments=await draftImages(data.root).catch(e=>{
        if (active) setError(errorMessage(e))
        return []
      })
      if (!active) return
      setLibrary(data)
      setImages(attachments)
      setDraft(localStorage.getItem('meshwork.notch.draft:'+data.root) ?? '')
    }).catch(e=>setError(errorMessage(e)))
    return ()=>{ active=false; clearInterval(timer) }
  },[])

  function edit(value:boolean) {
    setEditing(value)
    setSaved(false)
    void window.meshwork.notch(value?'edit':'browse')
  }

  async function changeImages(files:File[],remove?:number) {
    if (!library || busy) return
    setBusy(true)
    setError('')
    try {
      const next=images.filter((_,i)=>i!==remove)
      for (const file of files) next.push(await quickImage(file))
      await draftImages(library.root,next)
      setImages(next)
      requestAnimationFrame(()=>{
        editor.current?.focus()
        if (files.length) strip.current?.lastElementChild?.scrollIntoView({block:'nearest',inline:'nearest'})
      })
    } catch (e) {
      setError(e instanceof RangeError ? tr('Images must be 20 MiB or smaller.') : tr('Could not update images.'))
    } finally { setBusy(false) }
  }

  async function write(input:NoteWrite) {
    if (!library || busy) return
    setBusy(true)
    setError('')
    try {
      if (input.revision===null && images.length) {
        const links=await saveImages(images,library.root,input.path)
        input.body=(input.body.trim() ? input.body+'\n\n' : '')+links
      }
      const result=await window.meshwork.saveNote(input)
      setLibrary({...library,notes:[result,...library.notes.filter(note=>note.path!==result.path)]})
      if (input.revision===null) {
        if (images.length) {
          setImages([])
          await draftImages(library.root,[]).catch(()=>setError(tr('Could not clear image drafts.')))
        }
        setDraft('')
        localStorage.removeItem(draftKey)
        edit(false)
        setSaved(true)
      }
      localStorage.setItem('meshwork.notch.change',crypto.randomUUID())
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  function save() {
    if (!library || !hasContent) return
    void write({root:library.root,path:'Quick Notes/'+dayKey()+'-'+crypto.randomUUID()+'.md',
      revision:null,body:draft,title:Array.from(draft.trim().split(/\r?\n/)[0]).slice(0,64).join('') || tr('Image note')+' '+time})
  }
  const close=()=>void window.meshwork.notch('close')
  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (event.key==='Escape' && !event.isComposing && !busy) {
        if (editing) edit(false)
        else close()
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[editing,busy])

  return <div className="notch">
    <header><strong>{editing?tr('Quick note'):tr('Today')}</strong>
      <small>{now.toLocaleDateString(tr.language,{month:'short',day:'numeric',weekday:'short'})}</small>
      <button aria-label={tr('Open Meshwork')} title={tr('Open Meshwork')} disabled={busy}
        onClick={()=>void window.meshwork.notch('openMain')}><PanelsTopLeft size={16}/></button>
      <button aria-label={tr('Close')} disabled={busy} onClick={close}><ChevronUp size={16}/></button>
    </header>
    {editing ? <div className="notch-editor">
      <textarea ref={editor} autoFocus value={draft} readOnly={busy} placeholder={tr('Write a note or paste an image…')} aria-label={tr('Quick note')}
        onPaste={e=>{
          const files=Array.from(e.clipboardData.files).filter(file=>file.type.startsWith('image/'))
          if (!files.length) return
          e.preventDefault()
          void changeImages(files)
        }}
        onChange={e=>{setDraft(e.target.value); localStorage.setItem(draftKey,e.target.value)}}
        onKeyDown={e=>{
          if (e.metaKey && e.key==='Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save() }
        }}/>
      {images.length>0 && <div ref={strip} className="quick-images">
        {images.map((image,index)=><button key={index} disabled={busy} onClick={()=>void changeImages([],index)}
          aria-label={tr('Remove image {}',index+1)} title={tr('Remove image {}',index+1)}>
          <img src={image.thumbnail} alt=""/><X size={13}/>
        </button>)}
      </div>}
      <footer><button disabled={busy} onClick={()=>edit(false)}>{tr('Back')}</button>
        <button disabled={busy || !hasContent} onClick={save}>{tr('Save to Notes')}　⌘ ↵</button></footer>
    </div> : <>
      <div className="notch-event">
        {event ? <><time>{event.time==='All day'?tr('All day'):event.time.split(' – ')[0]}<small>{event.time.split(' – ')[1]}</small></time>
          <div><span title={event.title}>{event.title}</span><small>{event.source}</small></div>
          {minutes!==undefined && minutes>0 && minutes<=60 && <small className="notch-countdown">{tr('In {} min',minutes)}</small>}</>
          : <><CalendarDays size={18}/><small>{agenda?.warning || tr('No upcoming events')}</small></>}
      </div>
      <div className="notch-tasks">
        {library && tasks.map(({note,item})=><label key={note.path+':'+item.index}>
          <input type="checkbox" checked={false} disabled={busy} onChange={()=>void write({
            root:library.root,path:note.path,revision:note.revision,tags:note.tags,title:note.title,body:toggleAction(note.body,item),
          })}/><span title={item.text}>{item.text}</span>
          <small>{item.schedule?.time || item.schedule?.due || item.schedule?.plan}</small>
        </label>)}
        {!tasks.length && <small>{library ? tr('No pending items') : !error && tr('Loading…')}</small>}
      </div>
      <button className="notch-write" disabled={!library || busy} onClick={()=>edit(true)}>
        <SquarePen size={16}/>{saved?tr('Saved · Write another'):(draft || images.length)?tr('Resume draft'):tr('Quick note')}<ArrowUpRight size={15}/>
      </button>
    </>}
    {error && <small role="alert" title={error}>{error}</small>}
  </div>
}
