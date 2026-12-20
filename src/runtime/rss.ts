import { join } from 'node:path'
import { lstat,writeFile,rename,unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { directory,readDocument } from './library.ts'
import { markId,rssRequest,rssState,type RssState } from '../shared/rss.ts'

const name='meshwork.rss.json'
const limit=16*1024*1024

// Run inside the same library write queue as notes. Apply only the caller's
// changes to the latest file, so marking an article cannot undo a remote edit.
export async function updateRss(root:string,raw:unknown):Promise<RssState> {
  const input=rssRequest.parse(raw)
  if (input.root!==root) throw Error('Library changed.')
  await directory(root)
  const missing=(e:NodeJS.ErrnoException)=>{if(e.code!=='ENOENT') throw e}
  if (await lstat(join(root,'.'+name+'.icloud')).catch(missing)) throw Error('Download meshwork.rss.json in Finder first.')
  const file=await readDocument(root,name,limit).catch(missing)
  const state:RssState=file?rssState.parse(JSON.parse(file.body)):{version:1,sources:[],read:[]}
  if (!input.put?.length && !input.remove?.length && !input.marks?.length) return state
  const sources=new Map(state.sources.map(s=>[s.url,s]))
  const read=new Map(state.read.map(m=>[markId(m),m]))
  for (const source of input.put??[]) {
    if (!input.migrate || !sources.has(source.url)) sources.set(source.url,source)
  }
  for (const url of input.remove??[]) sources.delete(url)
  for (const m of input.marks??[]) {
    if (m.read) read.set(markId(m),{feed:m.feed,key:m.key})
    else read.delete(markId(m))
  }
  const next:RssState={version:1,sources:[...sources.values()],read:[...read.values()]}
  const body=JSON.stringify(next)+'\n'
  if (body===file?.body) return next
  if (Buffer.byteLength(body)>limit) throw Error('RSS state exceeds 16 MB.')
  const target=join(root,name)
  const options={flag:'wx',mode:0o600,flush:true}
  if (!file) await writeFile(target,body,options)
  else {
    const tmp=join(root,'.'+randomUUID()+'.tmp')
    try {
      await writeFile(tmp,body,options)
      if ((await readDocument(root,name,limit)).revision!==file.revision) throw Error('RSS changed on another device. Refresh and retry.')
      await rename(tmp,target)
    } finally {await unlink(tmp).catch(()=>{})}
  }
  return next
}
