import { useEffect,useRef,useState } from 'react'
import { Readability } from '@mozilla/readability'
import { chatWebUrl } from '../shared/chat.ts'
import type { Note } from '../shared/library.ts'
import { useText } from './language.ts'
import { plain,type Entry } from './reading-data.ts'

export function articleUrl(input:string) {
  const href=chatWebUrl(input.trim())
  if (!href || href.length>8192) return
  const url=new URL(href)
  url.hash=''
  return url.href
}

function extract(html:string,source:string) {
  const doc=new DOMParser().parseFromString(html,'text/html')
  const text=(selector:string)=>doc.querySelector(selector)?.textContent?.trim()
  const meta=(name:string)=>doc.querySelector('meta[property="'+name+'"]')?.getAttribute('content')
  const title=meta('og:title') || doc.title
  const wechat=new URL(source).hostname==='mp.weixin.qq.com'
  if (wechat) {
    const content=doc.querySelector('#js_content')
    if (!content) throw Error('No public WeChat article')
    return {title:text('#activity-name')||title,author:text('#js_name')||text('#js_author_name')||'',body:plain(content.innerHTML)}
  }
  if (/^(just a moment|access denied|sign in|安全验证|环境异常|请完成验证)/i.test(title.trim())) throw Error('Verification page')
  const result=new Readability(doc,{maxElemsToParse:40000}).parse()
  return {title:result?.title||title,author:result?.byline||'',body:plain(result?.content??'')}
}

// Store the snapshot as a quotation, so checkboxes in an article never become planner tasks.
export function webEntries(notes:Note[]):Entry[] {
  return notes.flatMap(note=>{
    const id=/^Reading\/Articles\/([a-f0-9-]{36})\.md$/.exec(note.path)?.[1]
    if (!id) return []
    const [link,time,author,,...lines]=note.body.replaceAll('\r\n','\n').split('\n')
    const url=articleUrl(/^<(.+)>$/.exec(link)?.[1]??'')
    if (!url || !time || !author || !lines.length) return []
    return [{id,url,title:note.title||new URL(url).hostname,date:Date.parse(time)||note.modified,
      author:author.replace(/^> /,''),body:lines.map(line=>line.replace(/^> ?/,'')).join('\n'),
      format:'WEB',full:true,page:1,count:1,clips:[]}]
  })
}

async function saveArticle(root:string,url:string,title:string,author:string,body:string) {
  const library=await window.meshwork.loadLibrary()
  if (library.root!==root) throw Error('Library changed.')
  if (webEntries(library.notes).some(i=>i.url===url)) return
  const byline=author.trim()||new URL(url).hostname
  const content='<'+url+'>\n'+new Date().toISOString()+'\n> '+byline+'\n\n> '+body.trim().replace(/\r\n?|\n/g,'\n> ')
  const note=await window.meshwork.saveNote({root,path:'Reading/Articles/'+crypto.randomUUID()+'.md',
    revision:null,title:title.trim(),body:content})
  return webEntries([note])[0]
}

export async function clipFeedArticle(root:string,item:Entry) {
  const url=articleUrl(item.url??'')
  if (!url) throw Error('Invalid URL')
  let body=item.body??''
  if (!item.full) {
    const page=await window.meshwork.fetchReading(url)
    const article=extract(page.text,page.url)
    if (!article.body) throw Error('No article text found')
    if (article.body.length>body.length) body=article.body
  }
  if (!body.trim()) throw Error('No article text found')
  return saveArticle(root,url,item.title.replace(/\s+/g,' '),item.author.replace(/\s+/g,' '),body)
}

export function WebClip({root,initial,close,saved}:{root:string;initial:string;close():void;saved(item:Entry):void}) {
  const tr=useText()
  const dialog=useRef<HTMLDialogElement>(null)
  const [input,setInput]=useState(initial)
  const [stage,setStage]=useState<'link'|'fetching'|'edit'|'saving'>('link')
  const [title,setTitle]=useState('')
  const [author,setAuthor]=useState('')
  const [body,setBody]=useState('')
  const [message,setMessage]=useState('')
  const url=articleUrl(input)
  const editing=stage==='edit'||stage==='saving'
  const pending=stage==='fetching'||stage==='saving'
  useEffect(()=>{
    dialog.current?.showModal()
    if (initial) void preview()
  },[])

  async function preview(manual=false) {
    if (!url) return
    setMessage('')
    if (!manual) {
      setStage('fetching')
      try {
        const result=await window.meshwork.fetchReading(url)
        const draft=extract(result.text,new URL(url).hostname==='mp.weixin.qq.com'?url:result.url)
        if (!draft.body) throw Error('Empty article')
        setTitle(draft.title.replace(/\s+/g,' ').slice(0,1024))
        setAuthor(draft.author.replace(/\s+/g,' ').slice(0,256))
        setBody(draft.body)
      } catch {
        setMessage(tr('Could not extract this page. If it requires verification or sign-in, copy the article text here.'))
      }
    }
    setStage('edit')
  }
  async function save() {
    if (!url || !title.trim() || !body.trim()) return
    setStage('saving')
    try {
      const article=await saveArticle(root,url,title,author,body)
      if (!article) {
        setMessage(tr('This link is already in Web clips.'))
        setStage('edit')
        return
      }
      saved(article)
    } catch(e) {
      setStage('edit')
      setMessage(e instanceof Error?e.message:String(e))
    }
  }
  return <dialog ref={dialog} className="web-clip" aria-labelledby="web-clip-title"
    onCancel={e=>{e.preventDefault();if(stage!=='saving') close()}}>
    <form onSubmit={e=>{e.preventDefault();if(!pending) void (editing?save():preview())}}>
      <h2 id="web-clip-title">{tr('Clip article')}</h2>
      <label>{tr('Article link')}<input autoFocus type="url" value={input} required readOnly={editing||pending}
        placeholder="https://mp.weixin.qq.com/s/…" onChange={e=>{setInput(e.target.value);setMessage('')}}/></label>
      {message && <p role="alert">{message}</p>}
      {editing ? <>
        <label>{tr('Title')}<input name="title" required maxLength={1024} value={title} onChange={e=>setTitle(e.target.value)}/></label>
        <label>{tr('Author or publication')}<input name="author" maxLength={256} value={author} onChange={e=>setAuthor(e.target.value)}/></label>
        <label>{tr('Article text')}<textarea required value={body} onChange={e=>setBody(e.target.value)}/></label>
        <small>{tr('Text and source will be saved to Reading/Articles in your library.')}</small>
      </>:<p>{tr('Paste a public article link to preview its text, or paste the text yourself.')}</p>}
      <footer>
        {!editing && <button type="button" disabled={!url||pending} onClick={()=>preview(true)}>{tr('Paste text manually')}</button>}
        <span className="reading-space"/>
        <button type="button" disabled={stage==='saving'} onClick={close}>{tr('Cancel')}</button>
        <button className="reading-add" disabled={pending||!url||(editing&&(!title.trim()||!body.trim()))}>{tr(pending?'Loading…':editing?'Save article':'Extract text')}</button>
      </footer>
    </form>
  </dialog>
}
