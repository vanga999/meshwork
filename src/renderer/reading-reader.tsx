import { type WheelEvent,useCallback,useEffect,useRef,useState } from 'react'
import { Maximize2,Minimize2,Newspaper,ArrowLeft,Bookmark,ChevronLeft,ChevronRight,ExternalLink,Highlighter,NotebookPen,Star,Archive,ArchiveRestore,Trash2 } from 'lucide-react'
import { clipFeedArticle } from './web-clip.tsx'
import { Book } from './reading-book.tsx'
import { useText } from './language.ts'
import { extractArticle,type Entry,type Clip } from './reading-data.ts'

function highlights(host:HTMLElement,clips:Clip[]) {
  const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT)
  const nodes:{node:Node;start:number}[]=[]
  let text=''
  while (walker.nextNode()) {
    nodes.push({node:walker.currentNode,start:text.length})
    text+=walker.currentNode.textContent
  }
  const ranges:Range[]=[]
  for (const clip of clips) {
    const start=text.startsWith(clip.quote,clip.offset)?clip.offset:text.indexOf(clip.quote)
    if (start<0) continue
    const end=start+clip.quote.length
    const a=nodes.findLast(n=>n.start<=start), b=nodes.findLast(n=>n.start<end)
    if (!a || !b) continue
    const range=new Range()
    range.setStart(a.node,start-a.start)
    range.setEnd(b.node,end-b.start)
    ranges.push(range)
  }
  CSS.highlights.set('reading',new Highlight(...ranges))
}

export function Reader({root,item,patch,back,deleteBook,fail,clipped,clipFailed}:{clipped(article:Entry):void;clipFailed(url:string):void;root:string;item:Entry;patch(changes:Partial<Entry>):void;back():void;deleteBook():void;fail(e:unknown):void}) {
  const tr=useText()
  const scroll=useRef<HTMLDivElement>(null)
  const host=useRef<HTMLDivElement>(null)
  const [zoom,setZoom]=useState(1)
  const [draft,setDraft]=useState<Clip>()
  const [focused,setFocused]=useState(false)
  const focusLabel=tr(focused?'Exit focus mode':'Enter focus mode')
  const [panel,setPanel]=useState(false)
  const [saved,setSaved]=useState(false)
  const [busy,setBusy]=useState(false)
  const [version,rendered]=useState(0)
  const ready=useCallback(()=>rendered(v=>v+1),[])
  const isPdf=item.format==='PDF'
  const book=isPdf||item.format==='EPUB'
  useEffect(()=>{
    highlights(host.current!,item.clips.filter(c=>c.page===item.page))
    return ()=>{CSS.highlights.delete('reading')}
  },[item.clips,item.page,item.body,version])
  useEffect(()=>{
    scroll.current?.scrollTo(0,0)
    setDraft(undefined)
  },[item.page,item.body])
  useEffect(()=>{
    const area=scroll.current
    if (!area || !book || !version) return
    area.scrollTop=(item.position??0)*(area.scrollHeight-area.clientHeight)
    function remember() {
      if (!area || area.scrollHeight<=area.clientHeight) return
      const position=Math.max(0,Math.min(1,area.scrollTop/(area.scrollHeight-area.clientHeight)))
      if (Math.abs(position-(item.position??0))>0.002) patch({position})
    }
    area.addEventListener('scrollend',remember)
    return ()=>area.removeEventListener('scrollend',remember)
  },[book,item.page,item.position,version,patch])
  function toggleArchive() {
    const message=item.archived
      ? tr('Restore “{}” to your bookshelf?',item.title)
      : tr('Archive “{}”? You can still read or restore it under Books → Archived.',item.title)
    if (window.confirm(message)) patch({archived:!item.archived})
  }
  function capture() {
    const selection=window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed || !host.current?.contains(selection.getRangeAt(0).commonAncestorContainer)) return
    const range=selection.getRangeAt(0)
    const before=document.createRange()
    before.selectNodeContents(host.current)
    before.setEnd(range.startContainer,range.startOffset)
    const quote=range.toString().slice(0,10000)
    if (quote.trim()) setDraft({page:item.page,offset:before.toString().length,quote,comment:''})
  }
  function note(clip?:Clip) {
    if (item.feed && !clip) patch({linked:true})
    const page=clip?.page??item.page
    const link='[↗ '+tr('Source')+(book?' · '+page:'')+'](meshwork://read/'+item.id+'/'+page+')'
    const content=clip ? '> '+clip.quote.replace(/\r?\n/g,'\n> ')+'\n\n'+link+(item.url?' · <'+item.url+'>':'')+'\n\n'+clip.comment : undefined
    window.dispatchEvent(new CustomEvent('reading-note',{detail:{root,link,id:item.id,title:item.title.replace(/[\r\n\0]/g,' ').slice(0,1024),content}}))
  }
  async function clip() {
    setBusy(true)
    try {
      const article=await clipFeedArticle(root,item)
      if (article) clipped(article)
      setSaved(true)
    } catch(e) {
      if (item.url) clipFailed(item.url)
      else fail(e)
    } finally { setBusy(false) }
  }
  async function fullText() {
    setBusy(true)
    try {
      const {text}=await window.meshwork.fetchReading(item.url!)
      patch({body:extractArticle(text),full:true})
    } catch(e) { fail(e) } finally {setBusy(false)}
  }
  const go=(page:number)=>patch({position:0,page:Math.max(1,Math.min(page,item.count)),opened:Date.now()})
  // Keep the gesture across page renders so momentum can't turn another page.
  const swipe=useRef({last:-Infinity,x:0,y:0,done:false})
  function swipePage(event:WheelEvent<HTMLDivElement>) {
    const area=event.currentTarget
    if (event.defaultPrevented || event.deltaMode!==0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.timeStamp-swipe.current.last>160) swipe.current={last:event.timeStamp,x:0,y:0,done:false}
    const gesture=swipe.current
    gesture.last=event.timeStamp
    if (gesture.done) return
    if (draft || area.scrollWidth>area.clientWidth || document.querySelector('dialog[open]')) {
      gesture.done=true
      return
    }
    gesture.x+=event.deltaX
    gesture.y+=Math.abs(event.deltaY)
    const distance=Math.abs(gesture.x)
    if (gesture.y>=24 && gesture.y>=distance) gesture.done=true
    if (gesture.done || distance<60 || distance<gesture.y*1.5) return
    gesture.done=true
    const next=item.page+Math.sign(gesture.x)
    if (next>=1 && next<=item.count) go(next)
  }
  useEffect(()=>{
    if (!isPdf && !focused) return
    function turn(event:KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (document.querySelector('dialog[open]')) return
      if (focused && event.key==='Escape') {
        event.preventDefault()
        setFocused(false)
        return
      }
      const step=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0
      if (!step || draft?.comment) return
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true],[role=tablist],[role=textbox]')) return
      event.preventDefault()
      const next=item.page+step
      if (next>=1 && next<=item.count) go(next)
    }
    window.addEventListener('keydown',turn)
    return ()=>window.removeEventListener('keydown',turn)
  },[focused,isPdf,item.page,item.count,draft?.comment,patch])
  return <section className="reading-reader" data-focused={focused || undefined}>
    <div className="reading-bar">
      <button title={tr('Back')} onClick={back}><ArrowLeft/></button>
      <strong>{item.title}</strong>
      {item.url && <>
        {!item.full && <button disabled={busy} onClick={fullText}>{tr(busy?'Loading…':'Full text')}</button>}
        <button title={tr('Original article')} onClick={()=>void window.meshwork.openChatLink(item.url!).catch(fail)}><ExternalLink/></button>
      </>}
      {item.feed && item.url && <button disabled={busy||saved} onClick={clip} title={tr('Save to Web clips')}><Newspaper/>{tr(saved?'Saved':'Clip')}</button>}
      {book && <button className="reading-focus" aria-label={focusLabel} title={focusLabel+(focused?' (Esc)':'')}
        onClick={()=>setFocused(!focused)}>{focused?<Minimize2/>:<Maximize2/>}</button>}
      <button title={tr('Read later')} aria-pressed={!!item.later} onClick={()=>patch({later:!item.later})}><Bookmark/></button>
      <button title={tr('Favorite')} aria-pressed={!!item.star} onClick={()=>patch({star:!item.star})}><Star/></button>
      <button title={tr('Reading note')} onClick={()=>note()}><NotebookPen/></button>
      <button title={tr('Highlights')} aria-pressed={panel} onClick={()=>setPanel(!panel)}><Highlighter/>{item.clips.length}</button>
      {book && <button title={tr(item.archived?'Restore':'Archive')} aria-label={tr('Archive')} aria-pressed={!!item.archived} onClick={toggleArchive}>
        {item.archived?<ArchiveRestore/>:<Archive/>}
      </button>}
      {book && <button title={tr('Delete book')} onClick={deleteBook}><Trash2/></button>}
    </div>
    <div className="reading-paper">
      <div ref={scroll} className="reading-scroll" onWheel={isPdf?swipePage:undefined}>
        {!book && <header><h1>{item.title}</h1><small>{item.author} {item.date?new Date(item.date).toLocaleString():''}</small></header>}
        <div ref={host} className={isPdf?'reading-pdf-stage':undefined} onMouseUp={capture} onKeyUp={capture}>
          {book?<Book format={item.format==='PDF'?'PDF':'EPUB'} root={root} id={item.id} page={item.page} zoom={zoom} ready={ready}/>:
            <div className="reading-prose" style={{fontSize:17*zoom}}>{item.body||tr('Open the original article to read more.')}</div>}
        </div>
      </div>
      {panel && !focused && <aside>
        <h3>{tr('Highlights')}</h3>
        {!item.clips.length && <p>{tr('Select text to highlight or annotate.')}</p>}
        {item.clips.map((clip,index)=><section key={index}>
          <button onClick={()=>go(clip.page)}>{book?'#'+clip.page+' · ':''}{clip.quote}</button>
          <p>{clip.comment}</p>
          <button onClick={()=>note(clip)}><NotebookPen/>{tr('Append to note')}</button>
          <button title={tr('Delete')} onClick={()=>patch({clips:item.clips.filter(c=>c!==clip)})}><Trash2/></button>
        </section>)}
      </aside>}
    </div>
    {draft && <div className="reading-bar reading-draft">
      <input placeholder={tr('Add a comment…')} value={draft.comment} onChange={e=>setDraft({...draft,comment:e.target.value})}/>
      <button onClick={()=>{patch({clips:[...item.clips,draft]});setDraft(undefined);setPanel(true);window.getSelection()?.removeAllRanges()}}>{tr('Highlight')}</button>
      <button onClick={()=>{patch({clips:[...item.clips,draft]});note(draft);setDraft(undefined)}}>{tr('Append to note')}</button>
      <button onClick={()=>setDraft(undefined)}>×</button>
    </div>}
    <footer className="reading-bar">
      <button onClick={()=>setZoom(Math.max(0.5,zoom-0.1))}>A−</button>
      <button onClick={()=>setZoom(Math.min(2,zoom+0.1))}>A+</button>
      {isPdf && <button aria-pressed={zoom===1} onClick={()=>setZoom(1)}>{tr('Fit page')}</button>}
      {book && <>
        {item.chapters && <select className="reading-chapters" aria-label={tr('Chapters')} value={item.chapters.findLast(c=>c.first<=item.page)?.first} onChange={e=>go(Number(e.target.value))}>
          {item.chapters.map(c=><option key={c.first} value={c.first}>{c.title}</option>)}
        </select>}
        <button title={tr('Previous page')} aria-keyshortcuts={isPdf?'ArrowLeft':undefined} disabled={item.page===1} onClick={()=>go(item.page-1)}><ChevronLeft/></button>
        <input aria-label={tr('Page')} type="range" min={1} max={item.count} value={item.page} onChange={e=>go(Number(e.target.value))}/>
        <span>{item.page} / {item.count}</span>
        <button title={tr('Next page')} aria-keyshortcuts={isPdf?'ArrowRight':undefined} disabled={item.page===item.count} onClick={()=>go(item.page+1)}><ChevronRight/></button>
      </>}
      <button onClick={()=>patch({read:!item.read})}>{tr(item.read?'Mark unread':'Mark read')}</button>
    </footer>
  </section>
}
