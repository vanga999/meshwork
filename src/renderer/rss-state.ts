import { markId,type RssRequest,type RssState } from '../shared/rss.ts'
import type { Entry,Shelf,Source } from './reading-data.ts'

export function keepReference(i:Entry) {
  return !!(i.star || i.later || i.linked || i.clips.length)
}

export function lightweight(shelf:Shelf):Shelf {
  return {sources:[],items:shelf.items.filter(i=>i.format==='WEB'||(i.feed&&keepReference(i)))
    .map(({body:_body,full:_full,...item})=>item)}
}

function subscription({url,title,group}:Source) {
  return {url,title,group}
}

export function changes(root:string,old:Shelf,next:Shelf):RssRequest {
  const before=new Map(old.sources.map(s=>[s.url,s]))
  const after=new Set(next.sources.map(s=>s.url))
  const put=next.sources.filter(s=>{
    const prev=before.get(s.url)
    return !prev || s.group!==prev.group || s.title!==prev.title
  }).map(subscription)
  const remove=old.sources.filter(s=>!after.has(s.url)).map(s=>s.url)
  const flags=new Map(old.items.filter(i=>i.feed).map(i=>[i.id,!!i.read]))
  const marks=next.items.flatMap(i=>i.feed && i.key && !!i.read!==(flags.get(i.id)??false)
    ?[{feed:i.feed,key:i.key,read:!!i.read}]:[])
  return {root,put,remove,marks}
}

export function syncedShelf(local:Shelf,state:RssState):Shelf {
  const read=new Set(state.read.map(markId))
  const urls=new Set(state.sources.map(s=>s.url))
  const old=new Map(local.sources.map(s=>[s.url,s]))
  return {
    sources:state.sources.map(s=>({...s,updated:old.get(s.url)?.updated,error:old.get(s.url)?.error})),
    items:local.items.filter(i=>!i.feed || urls.has(i.feed) || keepReference(i))
      .map(i=>i.feed?{...i,read:read.has(markId(i))}:i)
  }
}

export function mergeFeed(shelf:Shelf,source:Source,items:Entry[],read:Set<string>):Shelf {
  const old=shelf.sources.find(s=>s.url===source.url)
  const known=new Map(shelf.items.filter(i=>i.feed===source.url).map(i=>[i.key,i]))
  const incoming=items.map(i=>{
    const previous=known.get(i.key)
    known.delete(i.key)
    if (!previous) return {...i,read:read.has(markId(i))}
    return {...previous,title:i.title,author:i.author,date:i.date,url:i.url||previous.url,
      body:previous.full?previous.body:i.body}
  })
  return {
    sources:old?shelf.sources.map(s=>s===old?{...old,...source,error:undefined}:s):[...shelf.sources,source],
    items:[...incoming,...[...known.values()].filter(keepReference),...shelf.items.filter(i=>i.feed!==source.url)]
  }
}
