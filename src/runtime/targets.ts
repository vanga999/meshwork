import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dayKey } from '../shared/planner.ts'
import { remapTarget, subtargetTrash, targetSchema, targetWrite, uniqueLinks, type Target, type TargetData } from '../shared/targets.ts'

const limit = 4 * 1024 * 1024
const hash = (body:string) => createHash('sha256').update(body).digest('hex')
const missing = (e:unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'

async function targetDir(root:string,create=false) {
  if (await realpath(root)!==root) throw new Error('Library changed.')
  let dir = root
  for (const name of ['.meshwork','targets']) {
    dir = join(dir,name)
    if (create) await mkdir(dir).catch(e=>{ if(e.code!=='EEXIST') throw e })
    if (await realpath(dir)!==dir) throw new Error('Invalid targets directory.')
  }
  return dir
}

async function read(dir:string,name:string):Promise<Target> {
  const file = await open(join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size>limit) throw new Error('Invalid target file.')
    const body = new TextDecoder('utf-8',{fatal:true}).decode(await file.readFile())
    const data = targetSchema.parse(JSON.parse(body))
    if (data.id+'.json'!==name) throw new Error('Unexpected target filename.')
    return {...data,revision:hash(body)}
  } finally { await file.close() }
}

export async function readTargets(root:string,skipped:string[]) {
  const targets:Target[] = []
  try {
    const dir = await targetDir(root)
    for (const name of await readdir(dir)) {
      if (!name.endsWith('.json') && !name.endsWith('.json.icloud')) continue
      try { targets.push(await read(dir,name)) }
      catch { skipped.push('.meshwork/targets/'+name) }
    }
  } catch(e) { if (!missing(e)) skipped.push('.meshwork/targets') }
  return targets
}

async function persist(dir:string,raw:TargetData,revision:string|null) {
  const data = targetSchema.parse(raw)
  const body = JSON.stringify(data,null,2)+'\n'
  if (Buffer.byteLength(body)>limit) throw new Error('Target exceeds 4 MiB.')
  const name = data.id+'.json'
  const dest = join(dir,name)
  if (!revision) {
    await writeFile(dest,body,{flag:'wx',mode:0o600})
  } else {
    const tmp = join(dir,'.'+randomUUID()+'.tmp')
    await writeFile(tmp,body,{flag:'wx',mode:0o600})
    try {
      if ((await read(dir,name)).revision!==revision) throw new Error('Target changed. Refresh before saving.')
      await rename(tmp,dest)
    } finally { await unlink(tmp).catch(()=>{}) }
  }
  return {...data,revision:hash(body)}
}

export async function saveTarget(root:string,raw:unknown):Promise<Target> {
  const {root:expected,id,revision,edit} = targetWrite.parse(raw)
  if (root!==expected) throw new Error('Document library changed. Refresh first.')
  const dir = await targetDir(root,true)
  const current = revision ? await read(dir,id+'.json') : undefined
  if (current && current.revision!==revision) throw new Error('Target changed. Copy your draft and refresh.')
  const now = new Date().toISOString()
  if (edit.kind==='details') {
    const value = edit.value
    if (value.parentId && (value.parentId===id || (await read(dir,value.parentId+'.json')).parentId))
      throw new Error('Choose a top-level parent.')
    if (current && !current.parentId && value.parentId) {
      const skipped:string[] = []
      if ((await readTargets(root,skipped)).some(t=>t.parentId===id) || skipped.length)
        throw new Error('Reassign children and resolve unreadable targets before choosing a parent.')
    }
    // Keep existing v1 history for compatibility without recording new edits.
    const changes = current?.changes ?? []
    return persist(dir,{...value,schemaVersion:1,id,created:current?.created??now,updated:now,
      links:current?.links??[],reviews:current?.reviews??[],changes},revision)
  }
  if (!current) throw new Error('Select an existing target.')
  const {revision:previous,...data} = current
  if (edit.kind==='links') data.links = uniqueLinks(edit.value)
  else {
    const r = edit.value
    const today = dayKey()
    if (r.day>today) throw new Error('Choose today or an earlier review date.')
    if (r.day===today) data.next = r.next
    data.reviews.unshift({...r,historical:r.day!==today,id:randomUUID(),created:now,criteria:data.criteria,due:data.due})
    data.reviews.sort((a,b)=>b.day.localeCompare(a.day))
  }
  return persist(dir,{...data,updated:now},previous)
}

export async function trashSubtarget(root:string,raw:unknown,
  confirm:(title:string,zh:boolean)=>Promise<boolean>,trash:(path:string)=>Promise<void>) {
  const input=subtargetTrash.parse(raw)
  if (root!==input.root) throw new Error('Document library changed. Refresh first.')
  const name=input.id+'.json'
  async function checkedTarget() {
    const dir=await targetDir(root)
    const target=await read(dir,name)
    if (target.parentId!==input.parentId || target.revision!==input.revision)
      throw new Error('Subtarget changed. Refresh before deleting.')
    return {dir,title:target.title}
  }
  const {title}=await checkedTarget()
  if (!await confirm(title,input.language==='zh-CN')) return false
  const {dir}=await checkedTarget()
  await trash(join(dir,name))
  return true
}

export async function moveTargetLinks(root:string,from:string,to:string,folder:boolean) {
  const skipped:string[] = []
  for (const {revision,...data} of await readTargets(root,skipped)) {
    const next = remapTarget(data,from,to,folder)
    if (JSON.stringify(next)===JSON.stringify(data)) continue
    try { await persist(await targetDir(root),next,revision) }
    catch { skipped.push(data.title) }
  }
  return skipped
}
