import { lightweight } from './rss-state.ts'
import { Readability } from '@mozilla/readability'
import { unzipSync, strFromU8 } from 'fflate'

export type ReadingPage='books'|'feeds'|'later'|'web'
export type Clip={page:number;quote:string;comment:string;offset:number}
export type Entry={
  id:string;title:string;author:string;date:number;format:'PDF'|'EPUB'|'RSS'|'WEB'
  page:number;count:number;position?:number;read?:boolean;linked?:boolean;later?:boolean;star?:boolean;opened?:number
  feed?:string;key?:string;url?:string;body?:string;full?:boolean;clips:Clip[]
  chapters?:import('../shared/books.ts').BookRecord['chapters']
  cover?:string;tags?:string;revision?:string;archived?:boolean
}
export type Source={url:string;title:string;group?:string;error?:string;updated?:number}
export type Shelf={items:Entry[];sources:Source[]}


const database=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('meshwork-reading',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('library')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>resolve(request.result)
})
export async function loadReading<T>(root:string) {
  const db=await database
  return new Promise<T|undefined>((resolve,reject)=>{
    const request=db.transaction('library').objectStore('library').get([root,''])
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function storeReading(root:string,shelf:Shelf) {
  const db=await database
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('library','readwrite')
    const store=tx.objectStore('library')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
    store.put(lightweight(shelf),[root,''])
  })
}

function address(value:string|undefined,base:string) {
  if (!value?.trim()) return
  try {
    const url=new URL(value,base)
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href
  } catch { return }
}
function xml(text:string) {
  const doc=new DOMParser().parseFromString(text,'application/xml')
  if (doc.querySelector('parsererror')) throw Error('Invalid XML')
  return doc
}
// Extract inert text only. No feed or ebook markup enters the live document.
export function plain(markup:string) {
  const template=document.createElement('template')
  template.innerHTML=markup
  template.content.querySelectorAll('script,style,noscript,svg,iframe').forEach(n=>n.remove())
  template.content.querySelectorAll('p,div,li,br,section,h1,h2,h3,h4,tr,blockquote').forEach(n=>n.after('\n\n'))
  return template.content.textContent.trim().replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n\n')
}
export function extractArticle(text:string) {
  const article=new Readability(new DOMParser().parseFromString(text,'text/html'),{maxElemsToParse:40000}).parse()
  const body=plain(article?.content ?? '')
  if (!body) throw Error('No article text found')
  return body.slice(0,500000)
}
function child(node:Element|undefined,name:string) {
  return node?.getElementsByTagNameNS('*',name)[0]
}
function value(node:Element|undefined,name:string) {
  return child(node,name)?.textContent.trim() ?? ''
}
export function parseFeed(text:string,url:string) {
  const items:Entry[]=[]
  let title=''
  function add(id:string,link:string,name:string,author:string,date:string,body:string) {
    const href=address(link,url)
    const key=id || href || name+date
    if (!key || items.some(i=>i.key===key)) return
    items.push({id:crypto.randomUUID(),format:'RSS',feed:url,key,url:href,title:(name || body || href || key).slice(0,500),
      author,date:Date.parse(date)||0,body:body.slice(0,100000),page:1,count:1,clips:[]})
  }
  if (text.trimStart().startsWith('{')) {
    const feed=JSON.parse(text)
    if (!Array.isArray(feed.items) || !feed.version?.startsWith('https://jsonfeed.org/version/')) throw Error('Invalid JSON Feed')
    title=String(feed.title||'')
    for (const item of feed.items.slice(0,200)) add(String(item.id??''),item.url,String(item.title??''),String(item.authors?.[0]?.name??''),item.date_published,
      String(item.content_text || plain(item.content_html||'') || item.summary || ''))
  } else {
    const doc=xml(text)
    const type=doc.documentElement.localName
    if (!['rss','RDF','feed'].includes(type)) throw Error('Invalid feed')
    title=value(doc.documentElement,'title')
    for (const item of [...doc.getElementsByTagNameNS('*',type==='feed'?'entry':'item')].slice(0,200)) {
      const link=[...item.getElementsByTagNameNS('*','link')].find(el=>['alternate',null].includes(el.getAttribute('rel')))
      add(value(item,'guid')||value(item,'id'),link?.getAttribute('href')||link?.textContent.trim()||'',value(item,'title'),
        value(item,'creator')||value(item,'author'),value(item,'pubDate')||value(item,'published')||value(item,'updated'),
        plain(value(item,'encoded')||value(item,'content')||value(item,'description')||value(item,'summary')))
    }
  }
  return {source:{url,title:title||new URL(url).hostname,updated:Date.now()},items}
}
export async function subscribe(url:string,discover=true):Promise<ReturnType<typeof parseFeed>> {
  const result=await window.meshwork.fetchReading(url)
  if (discover && /<html[\s>]/i.test(result.text.slice(0,2048))) {
    const doc=new DOMParser().parseFromString(result.text,'text/html')
    const alternate=address(doc.querySelector('link[rel~="alternate"][type*="rss"],link[type*="atom"],link[type="application/feed+json"]')?.getAttribute('href')??'',result.url)
    if (alternate) return subscribe(alternate,false)
  }
  return parseFeed(result.text,url)
}

export function epub(bytes:Uint8Array) {
  let size=0
  const files=unzipSync(bytes,{filter:file=>{
    if (!/\.(xml|opf|x?html?|jpe?g|png|webp)$/i.test(file.name)) return false
    size+=file.originalSize
    if (size>128*1024*1024) throw Error('EPUB exceeds 128 MB unpacked')
    return true
  }})
  function read(path:string) {
    if (!files[path]) throw Error('Missing EPUB resource: '+path)
    return strFromU8(files[path])
  }
  const path=xml(read('META-INF/container.xml')).querySelector('rootfile')?.getAttribute('full-path')
  if (!path) throw Error('Invalid EPUB')
  const opf=xml(read(path)).documentElement
  const manifest=new Map([...opf.querySelectorAll('manifest item')].map(item=>[item.id,
    decodeURIComponent(new URL(item.getAttribute('href')!,'https://book.invalid/'+path).pathname.slice(1))]))
  const pages:string[]=[]
  const chapters:NonNullable<Entry['chapters']>=[]
  for (const item of opf.querySelectorAll('spine itemref')) {
    const chapter=manifest.get(item.getAttribute('idref')!)
    if (!chapter) continue
    const content=plain(read(chapter).replace(/^[\s\S]*?<body[^>]*>/i,''))
    if (!content) continue
    const offsets:number[]=[]
    chapters.push({path:chapter,title:content.split('\n',1)[0].slice(0,80),first:pages.length+1,offsets})
    for (let start=0;start<content.length;) {
      let end=start+2400
      const split=content.lastIndexOf('\n',end)
      if (end<content.length && split>start+1200) end=split+1
      if (end<content.length && /[\uDC00-\uDFFF]/.test(content[end])) end++
      offsets.push(start)
      pages.push(content.slice(start,end))
      start=end
    }
  }
  if (!pages.length) throw Error('No readable EPUB text')
  const coverId=opf.querySelector('[properties~="cover-image"]')?.id || opf.querySelector('meta[name="cover"]')?.getAttribute('content')
  return {pages,chapters,title:value(opf,'title'),author:value(opf,'creator'),image:coverId?files[manifest.get(coverId)??'']:undefined}
}

export function opmlSources(text:string) {
  if (text.length>2000000) throw Error('OPML exceeds 2 MB')
  const doc=xml(text)
  const sources=new Map<string,Source>()
  for (const node of doc.querySelectorAll('opml body outline[xmlUrl]')) {
    const raw=node.getAttribute('xmlUrl')!
    const url=address(raw,raw)
    if (!url) continue
    const group=node.parentElement?.getAttribute('text')??''
    sources.set(url,{url,title:node.getAttribute('text')||url,group})
  }
  if (!sources.size) throw Error('No subscriptions in OPML')
  return [...sources.values()]
}
export function exportSources(sources:Source[]) {
  const doc=xml('<opml version="2.0"><head><title>Meshwork</title></head><body/></opml>')
  const body=doc.querySelector('body')!
  const groups=new Map<string,Element>()
  for (const source of sources) {
    let parent:Element=body
    if (source.group) {
      if (!groups.has(source.group)) {
        const group=doc.createElement('outline')
        group.setAttribute('text',source.group)
        groups.set(source.group,group)
        body.append(group)
      }
      parent=groups.get(source.group)!
    }
    const outline=doc.createElement('outline')
    outline.setAttribute('text',source.title)
    outline.setAttribute('type','rss')
    outline.setAttribute('xmlUrl',source.url)
    parent.append(outline)
  }
  const link=document.createElement('a')
  link.download='Meshwork.opml'
  link.href=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)],{type:'text/x-opml'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
