import { loadReading,storeReading } from './reading-cache.ts'
import { useEffect,useRef,useState } from 'react'
import { WebClip,webEntries,articleUrl } from './web-clip.tsx'
import { Newspaper,Bookmark,BookOpen,CheckCheck,Grid2X2,List,Plus,RefreshCw,Rss,Trash2 } from 'lucide-react'
import { errorMessage } from './forms.tsx'
import { useText } from './language.ts'
import { opmlSources,exportSources,extractArticle,subscribe,type Entry,type ReadingPage,type Shelf,type Source } from './reading-data.ts'
import { changes,keepReference,lightweight,mergeFeed,syncedShelf } from './rss-state.ts'
import { markId } from '../shared/rss.ts'
import { importBook } from './reading-book.tsx'
import { Reader } from './reading-reader.tsx'
import './reading.css'

function filterEntry(i:Entry,filter:string) {
  if (i.archived || filter==='Archived') return !!i.archived && filter==='Archived'
  switch (filter) {
    case 'Favorites': return i.star
    case 'Unread': return !i.read
    case 'Finished reading': return i.read
    case 'Currently reading': return i.opened && !i.read
    case 'Want to read': return !i.opened && !i.read
    case 'Highlights': return i.clips.length
    case 'Today': return new Date(i.date).toDateString()===new Date().toDateString()
    default: return true
  }
}

const readingTabs=[
  {id:'books',label:'Books',Icon:BookOpen},
  {id:'feeds',label:'RSS',Icon:Rss},
  {id:'web',label:'Web clips',Icon:Newspaper},
  {id:'later',label:'Read later',Icon:Bookmark},
] as const

export function Reading({root,visible,show}:{root:string;visible:boolean;show():void}) {
  const [tab,setTab]=useState<ReadingPage>('books')
  const page=visible?tab:undefined
  const tr=useText()
  const [shelf,setShelf]=useState<Shelf>()
  const current=useRef<Shelf>(undefined)
  const [selected,select]=useState<string>()
  const activeArticle=useRef<string>(undefined)
  activeArticle.current=page==='later'?selected:undefined
  const [filter,setFilter]=useState('All')
  const [scope,setScope]=useState('')
  const [query,search]=useState('')
  const [list,setList]=useState(false)
  const [clipping,setClipping]=useState<string>()
  const [adding,setAdding]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const opml=useRef<HTMLInputElement>(null)
  const files=useRef<HTMLInputElement>(null)
  const fail=(e:unknown)=>setError(tr(errorMessage(e)))
  const readKeys=useRef(new Set<string>())
  const rssGeneration=useRef(0)
  const pendingMigration=useRef<Shelf>(undefined)
  async function syncRss() {
    const legacy=pendingMigration.current
    const token=++rssGeneration.current
    const migration=legacy?.sources.length?changes(root,{sources:[],items:[]},legacy):undefined
    const state=await window.meshwork.updateRss(migration?{...migration,migrate:true}:{root})
    if (token!==rssGeneration.current) return
    readKeys.current=new Set(state.read.map(markId))
    const data=syncedShelf(current.current!,state)
    pendingMigration.current=undefined
    setShelf(current.current=data)
    if (legacy?.items.some(i=>i.feed)||legacy?.sources.length) await storeReading(root,data).catch(fail)
    return data
  }
  const generation=useRef(0)
  const webGeneration=useRef(0)
  async function syncArticles() {
    const token=++webGeneration.current
    try {
      const library=await window.meshwork.loadLibrary()
      const data=current.current
      if (!data || library.root!==root || token!==webGeneration.current) return
      const previous=new Map(data.items.filter(i=>i.format==='WEB').map(i=>[i.id,i]))
      const articles=webEntries(library.notes).map(article=>{
        const old=previous.get(article.id)
        return {...old,...article,clips:old?.clips??[]}
      })
      setShelf(current.current={...data,items:[...articles,...data.items.filter(i=>i.format!=='WEB')]})
    } catch(e) {fail(e)}
  }
  async function syncBooks() {
    const token=++generation.current
    try {
      const {books,skipped}=await window.meshwork.listBooks(root)
      if (token!==generation.current || !current.current) return
      const {sources,items}=current.current
      setShelf(current.current={sources,items:[...books,...items.filter(i=>i.feed||i.format==='WEB')]})
      if (skipped.length) setError(tr('Download or repair book metadata in Finder.')+' '+skipped.join(', '))
    } catch(e) {fail(e)}
  }
  useEffect(()=>{
    let active=true
    void loadReading<Shelf>(root).then(async data=>{
      if (!active) return
      pendingMigration.current=data
      current.current=lightweight(data??{sources:[],items:[]})
      try { await syncRss() }
      catch(e) {
        fail(e)
        setShelf(current.current)
      }
      if (!active) return
      void syncBooks()
      void syncArticles()
    }).catch(fail)
    return ()=>{active=false;generation.current++;webGeneration.current++;rssGeneration.current++}
  },[root])
  useEffect(()=>{
    if (!page) return
    const reload=()=>{
      if (!current.current) return
      void syncBooks()
      if (page==='web'||page==='later') void syncArticles()
      if (page==='later') void syncRss().catch(fail)
    }
    reload()
    window.addEventListener('focus',reload)
    return ()=>window.removeEventListener('focus',reload)
  },[page])
  function save(next:Shelf) {
    const delta=changes(root,current.current!,next)
    setShelf(current.current=next)
    if (delta.put?.length || delta.remove?.length || delta.marks?.length) {
      rssGeneration.current++
      for (const m of delta.marks??[]) {
        if (m.read) readKeys.current.add(markId(m))
        else readKeys.current.delete(markId(m))
      }
      void window.meshwork.updateRss(delta).catch(e=>{
        fail(e)
        void syncRss().catch(fail)
      })
    }
    if (!pendingMigration.current) void storeReading(root,next).catch(fail)
  }
  async function deleteBook(entry:Entry) {
    if (!entry.revision) return
    try {
      const removed=await window.meshwork.trashBook({root,id:entry.id,revision:entry.revision,language:tr.language})
      if (removed) {
        select(undefined)
        await syncBooks()
      }
    } catch(e) {fail(e);await syncBooks()}
  }
  function patch(id:string,changes:Partial<Entry>) {
    const data=current.current!
    const old=data.items.find(i=>i.id===id)
    if (!old) return
    const updated={...old,...changes}
    const next={...data,items:data.items.map(i=>i.id===id?updated:i)}
    if (old.feed || old.format==='WEB') {save(next);return}
    generation.current++
    updated.revision=crypto.randomUUID()
    const book={...updated,version:1 as const,revision:updated.revision,format:old.format==='PDF'?'PDF' as const:'EPUB' as const}
    setShelf(current.current=next)
    void window.meshwork.saveBook({root,book,previous:old.revision!}).catch(e=>{fail(e);void syncBooks()})
  }
  function open(i:Entry,position?:number) {
    select(i.id)
    if (i.feed && i.url && !i.body) {
      void window.meshwork.fetchReading(i.url).then(({text})=>{
        if (current.current?.items.some(entry=>entry.id===i.id&&!entry.body))
          patch(i.id,{body:extractArticle(text),full:true})
      }).catch(fail)
    }
    patch(i.id,{position:position===undefined?i.position:0,page:Math.min(i.count,Math.max(1,position??i.page)),opened:Date.now(),read:i.feed||i.format==='WEB'?true:i.read})
  }
  function switchTab(next:ReadingPage) {
    if (next===tab) return
    setTab(next)
    select(undefined)
    setScope('');setFilter('All');search('');setAdding(false)
  }
  useEffect(()=>{
    function link(event:Event) {
      const [,id,num]=(event as CustomEvent<string>).detail.match(/read\/([^/]+)\/(\d+)$/)??[]
      const entry=current.current?.items.find(i=>i.id===id)
      if (!entry) { window.alert(tr('Source unavailable on this device.'));return }
      switchTab(entry.format==='WEB'?'web':entry.feed?'feeds':'books')
      show()
      open(entry,Number(num))
    }
    window.addEventListener('reading-link',link)
    return ()=>window.removeEventListener('reading-link',link)
  })

  async function addBooks(picked:File[]) {
    setBusy(true);setError('')
    try {
      for (const file of picked) {
        const {entry,data}=await importBook(file)
        const book={...entry,version:1 as const,revision:crypto.randomUUID(),format:entry.format==='PDF'?'PDF' as const:'EPUB' as const}
        await window.meshwork.saveBook({root,book,previous:null,data})
        await syncBooks()
      }
      setFilter('All');search('')
    } catch(e) {fail(e)} finally {setBusy(false)}
  }
  async function importSources(file:File) {
    try {
      const incoming=opmlSources(await file.text())
      const data=current.current!
      const fresh=incoming.filter(i=>!data.sources.some(s=>s.url===i.url))
      save({...data,sources:[...data.sources,...fresh]})
      setScope('')
      await refresh(fresh)
    } catch(e) {fail(e)}
  }
  const refreshing=useRef(false)
  async function refresh(sources:Source[],create=false) {
    refreshing.current=true
    setBusy(true);setError('')
    try {
      for (const source of sources) {
        try {
          const result=await subscribe(source.url,create)
          const data=current.current!
          if (!create && !data.sources.some(s=>s.url===source.url)) continue
          const next=mergeFeed(data,result.source,result.items,readKeys.current)
          if (create || !data.sources.some(s=>s.url===result.source.url)) save(next)
          else setShelf(current.current=next)
          if (create) {setAdding(false);setScope(result.source.url);setFilter('All');search('')}
        } catch(e) {
          fail(e)
          const data=current.current!
          if (!create) save({...data,sources:data.sources.map(s=>s.url===source.url?{...s,error:tr(errorMessage(e))}:s)})
        }
      }
    } finally {refreshing.current=false;setBusy(false)}
  }
  useEffect(()=>{
    if (!shelf) return
    if (page!=='feeds') {
      const timer=setInterval(()=>{
        if (!current.current) return
        const data=current.current
        const items=data.items.filter(i=>!i.feed||keepReference(i))
          .map(i=>i.feed&&i.id!==activeArticle.current?{...i,body:undefined,full:false}:i)
        setShelf(current.current={...data,items})
      },15*60000)
      return ()=>clearInterval(timer)
    }
    let active=true
    async function pull() {
      if (refreshing.current) return
      try {
        const latest=await syncRss()
        if (active && latest?.sources.length && !refreshing.current) await refresh(latest.sources)
      } catch(e) { fail(e) }
    }
    void pull()
    const timer=setInterval(pull,15*60000)
    const focus=()=>{if (!refreshing.current) void syncRss().catch(fail)}
    window.addEventListener('focus',focus)
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',focus)}
  },[page,!!shelf])
  useEffect(()=>{
    if (page!=='web' || selected || clipping!==undefined || !shelf) return
    function paste(event:ClipboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]') ||
        (event.target instanceof Element && event.target.closest('input,textarea,[contenteditable=true]'))) return
      const url=articleUrl(event.clipboardData?.getData('text/plain')??'')
      if (!url) return
      event.preventDefault()
      setClipping(url)
    }
    window.addEventListener('paste',paste)
    return ()=>window.removeEventListener('paste',paste)
  },[page,selected,clipping,!!shelf])
  if (!page) return null
  if (!shelf) return <div className="reading">{error||tr('Loading…')}</div>
  const {items,sources}=shelf
  const web=page==='web'
  const feeds=page==='feeds'
  const books=page==='books'
  const source=sources.find(s=>s.url===scope)
  const item=items.find(i=>i.id===selected)
  const pool=items.filter(i=>{
    if (feeds) return i.feed && (!scope||i.feed===scope)
    if (books) return i.format==='PDF'||i.format==='EPUB'
    return web?i.format==='WEB':i.later
  })
  const term=query.trim().toLowerCase()
  const results=pool.filter(i=>filterEntry(i,filter) && (!term || [i.title,i.author,i.url,i.body,i.tags,...i.clips.map(c=>c.comment+' '+c.quote)]
    .some(t=>t?.toLowerCase().includes(term))))
    .sort((a,b)=>feeds||web?b.date-a.date:(b.opened||b.date)-(a.opened||a.date))
  const resume=books && filter==='All' && !query && results.find(i=>i.opened&&!i.read)
  const filters=books?['All','Want to read','Currently reading','Finished reading','Favorites','Highlights','Archived']:['All','Unread','Today','Favorites','Highlights']
  function clipped(article:Entry) {
    webGeneration.current++
    const data=current.current!
    if (!data.items.some(i=>i.id===article.id)) save({...data,items:[article,...data.items]})
  }
  const reader=item && <Reader root={root} key={item.id} item={item} back={()=>select(undefined)} fail={fail} clipped={clipped} clipFailed={setClipping}
    patch={changes=>patch(item.id,changes)} deleteBook={()=>deleteBook(item)} archive={()=>{
      patch(item.id,{archived:!item.archived})
      select(undefined)
    }}/>
  function card(i:Entry) {
    const article=i.format==='WEB'||i.format==='RSS'
    const content=<button key={i.id} className="reading-card" aria-current={i.id===selected} onClick={()=>open(i)}>
      {!article && <div className="reading-cover">{i.cover?<img src={i.cover} alt=""/>:<><BookOpen/>{i.title}</>}</div>}
      <div>
        {article && <small>{sources.find(s=>s.url===i.feed)?.title??i.author} · {i.date?new Date(i.date).toLocaleDateString():''}</small>}
        <strong>{article&&!i.read && <i/>}{i.star?'★ ':''}{i.title}</strong>
        {article?<small>{i.body?.slice(0,120)}</small>:<small>{i.format} · {i.read?tr('Finished reading'):i.opened?Math.round(i.page/i.count*100)+'%':tr('Want to read')} {i.author}</small>}
      </div>
    </button>
    if (article) return content
    return <div key={i.id} className="reading-book-row">{content}
      <button className="reading-delete" title={tr('Delete book')} aria-label={tr('Delete book')+' '+i.title} onClick={()=>deleteBook(i)}><Trash2/></button>
    </div>
  }
  return <div className="reading">
    <div className="reading-tabs" role="tablist" aria-label={tr('Reading')}>
      {readingTabs.map(({id,label,Icon},index)=><button key={id} id={'reading-'+id} role="tab"
        aria-selected={page===id} tabIndex={page===id?0:-1} aria-controls="reading-panel"
        onClick={()=>switchTab(id)} onKeyDown={event=>{
          const last=readingTabs.length-1
          const next=event.key==='ArrowRight'?(index+1)%readingTabs.length:
            event.key==='ArrowLeft'?(index+last)%readingTabs.length:
            event.key==='Home'?0:event.key==='End'?last:undefined
          if (next===undefined) return
          event.preventDefault()
          event.currentTarget.parentElement!.querySelectorAll('button')[next].focus()
          switchTab(readingTabs[next].id)
        }}><Icon aria-hidden="true"/>{tr(label)}</button>)}
    </div>
    <div role="tabpanel" id="reading-panel" aria-labelledby={'reading-'+page}>
    {clipping!==undefined && <WebClip initial={clipping} root={root} close={()=>setClipping(undefined)} saved={article=>{
      clipped(article)
      setClipping(undefined);setError('')
      if (web) {setFilter('All');search('')}
    }}/>}
    {error && <div role="alert">{error}<button onClick={()=>setError('')}>×</button></div>}
    {!feeds && reader ? reader : <>
      <div className="reading-bar">
        <input type="search" placeholder={tr('Search')} value={query} onChange={e=>search(e.target.value)}/>
        <select value={filter} onChange={e=>setFilter(e.target.value)}>{filters.map(f=><option key={f} value={f}>{tr(f)} · {pool.filter(i=>filterEntry(i,f)).length}</option>)}</select>
        <span className="reading-space"/>
        {busy && <small>{tr('Loading…')}</small>}
        {web && <button className="reading-add" onClick={()=>setClipping('')}><Plus/>{tr('Clip article')}</button>}
        {feeds?<>
          <button title={tr('Mark all read')} disabled={!results.some(i=>!i.read)} onClick={()=>{
            const ids=new Set(results.map(i=>i.id))
            save({sources,items:items.map(i=>ids.has(i.id)?{...i,read:true}:i)})
          }}><CheckCheck/></button>
          <button title={tr('Refresh')} disabled={busy||!sources.length} onClick={()=>refresh(source?[source]:sources)}><RefreshCw/></button>
          <button className="reading-add" onClick={()=>setAdding(!adding)}><Plus/>{tr('Subscribe')}</button>
        </>:books && <>
          <button title={tr('Refresh')} onClick={()=>{setError('');void syncBooks()}}><RefreshCw/></button>
          <button title={tr('Change view')} onClick={()=>setList(!list)}>{list?<Grid2X2/>:<List/>}</button>
          <input hidden type="file" ref={files} multiple accept=".epub,.pdf" onChange={e=>{void addBooks(Array.from(e.target.files??[]));e.target.value=''}}/>
          <button className="reading-add" disabled={busy} onClick={()=>files.current?.click()}><Plus/>{tr('Import books')}</button>
        </>}
      </div>
      {books && <small className="reading-path" title={root+'/Books'}>{root.replace(/^.*\/com~apple~CloudDocs(?=\/|$)/,'iCloud Drive')}/Books</small>}
      {books && window.meshwork.platform==='darwin' && !root.includes('/com~apple~CloudDocs/') && <small className="reading-path">{tr('For iCloud sync, choose iCloud Drive / Meshwork in Settings before importing.')}</small>}
      {adding && <form className="reading-bar" onSubmit={e=>{
        e.preventDefault()
        const input=String(new FormData(e.currentTarget).get('url')).trim()
        const url=URL.parse(/^https?:\/\//i.test(input)?input:'https://'+input)?.href
        if (!url) { setError(tr('Enter a valid HTTP or HTTPS link.'));return }
        void refresh([{url,title:''}],true)
      }}>
        <input autoFocus name="url" required placeholder={tr('Website or feed URL')}/>
        <button disabled={busy}>{tr('Add')}</button>
        <button type="button" onClick={()=>setAdding(false)}>{tr('Cancel')}</button>
      </form>}
      <div className={'reading-body'+(feeds?' rss':'')}>
        {feeds && <aside className="reading-sources">
          <button aria-current={!scope} onClick={()=>{setScope('');select(undefined)}}><Rss/>{tr('All feeds')}</button>
          {sources.toSorted((a,b)=>(a.group??'').localeCompare(b.group??'')).map(s=><button key={s.url} title={s.error||s.url} aria-current={scope===s.url} onClick={()=>{setScope(s.url);select(undefined)}}>
            <strong>{s.error?'⚠ ':''}{s.group?s.group+' / ':''}{s.title}</strong><small>{items.filter(i=>i.feed===s.url&&!i.read).length}</small>
          </button>)}
          {source && <input className="reading-group" key={scope} placeholder={tr('Feed group')} defaultValue={source.group}
            onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur()}}
            onBlur={e=>{
              const group=e.currentTarget.value.trim()
              if (group!==(source.group??'')) save({items,sources:sources.map(s=>s===source?{...s,group}:s)})
            }}/>}
          {source && <button disabled={busy} onClick={()=>{
            if (!window.confirm(tr('Unsubscribe? Favorites, highlights and saved articles will be kept.'))) return
            save({items:items.filter(i=>i.feed!==scope||keepReference(i)),sources:sources.filter(s=>s!==source)})
            setScope('');select(undefined)
          }}><Trash2/>{tr('Unsubscribe')}</button>}
          <input ref={opml} type="file" accept=".opml,.xml" hidden onChange={e=>{
            if(e.target.files?.[0]) void importSources(e.target.files[0])
            e.target.value=''
          }}/>
          <button disabled={busy} onClick={()=>opml.current?.click()}>{tr('Import OPML')}</button>
          <button disabled={!sources.length} onClick={()=>exportSources(sources)}>{tr('Export OPML')}</button>
        </aside>}
        <section className="reading-results">
          {resume && <section className="reading-resume"><h3>{tr('Continue reading')}</h3>{card(resume)}</section>}
          {books && results.length>0 && <h3>{tr('Books')} · {results.length}</h3>}
          <div className={books&&!list?'reading-grid':'reading-list'}>{results.map(card)}</div>
          {!results.length && <div className="reading-empty"><BookOpen/><h3>{tr(query||filter!=='All'?'No results':books?'Import a PDF or EPUB':feeds?'No articles yet':web?'Save an article from the web':'Nothing saved yet')}</h3>
            <p>{tr(books?'Books and progress are saved in the Books folder of your document library.':feeds?'Subscribe to RSS, Atom or JSON Feed.':web?'Paste a WeChat or public article link here to preview it.':'Bookmark a book or article to find it here.')}</p></div>}
        </section>
        {feeds && (reader || <div className="reading-empty"><Rss/>{tr('Select an article')}</div>)}
      </div>
    </>}
    </div>
  </div>
}
