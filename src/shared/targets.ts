import { z } from 'zod'
import { dayKey, shiftDay } from './planner.ts'
import type { Note } from './library.ts'

const date = z.iso.date().or(z.literal(''))
const path = z.string().min(1).max(1024).refine(p =>
  p.split('/').every(part => part.trim() && !part.startsWith('.') && !/[\\:\x00-\x1f]/.test(part)))
const link = z.object({kind:z.enum(['folder','note']),path})
export type TargetLink = z.infer<typeof link>
export const states = ['Active','Paused','Achieved','Stopped'] as const
export const health = ['On track','At risk','Blocked'] as const
export const fields = z.object({
  title:z.string().trim().min(1).max(160), horizon:z.enum(['Short','Long']), parentId:z.uuid().nullable(),
  criteria:z.string().max(8000), due:date, next:date, state:z.enum(states),
})
export type TargetFields = z.infer<typeof fields>
const evidence = z.object({path,title:z.string(),originalPath:path})
export const reviewFields = z.object({
  day:z.iso.date(), stage:z.string().max(160), health:z.enum(health), summary:z.string().trim().min(1).max(16000),
  obstacle:z.string().max(8000), action:z.string().max(8000), next:date, evidence:z.array(evidence),
})
export type ReviewFields = z.infer<typeof reviewFields>
const review = reviewFields.extend({historical:z.boolean(),id:z.uuid(), created:z.iso.datetime(),criteria:z.string(),due:date})
const change = z.object({at:z.iso.datetime(),before:fields,after:fields})
export const targetSchema = fields.extend({
  schemaVersion:z.literal(1), id:z.uuid(), created:z.iso.datetime(), updated:z.iso.datetime(),
  links:z.array(link), reviews:z.array(review), changes:z.array(change),
}).strict()
export type TargetData = z.infer<typeof targetSchema>
export type Target = TargetData & {revision:string}
export const targetWrite = z.object({
  root:z.string(), id:z.uuid(), revision:z.string().length(64).nullable(),
  edit:z.discriminatedUnion('kind',[
    z.object({kind:z.literal('details'),value:fields}),
    z.object({kind:z.literal('links'),value:z.array(link)}),
    z.object({kind:z.literal('review'),value:reviewFields}),
  ]),
})
export type TargetWrite = z.infer<typeof targetWrite>
export const subtargetTrash = targetWrite.pick({root:true,id:true}).extend({
  parentId:z.uuid(), revision:z.string().length(64), language:z.enum(['en','zh-CN']),
})
export type SubtargetTrash = z.infer<typeof subtargetTrash>
export const archived = (t:TargetFields) => t.state === 'Achieved' || t.state === 'Stopped'
export const needsReview = (t:TargetFields,today=dayKey()) => t.state === 'Active' && !!t.next && t.next <= today
export type TargetFilter = 'Active'|'Due'|'Paused'|'Archive'
export function targetGroup(t?:Target):TargetFilter {
  return t && archived(t)?'Archive':t?.state==='Paused'?'Paused':'Active'
}

export function targetView(all:Target[],id?:string,filter?:TargetFilter) {
  const roots=new Map(all.filter(t=>!t.parentId).map(t=>[t.id,t]))
  // Keep orphaned records accessible while their parent file is missing.
  const root=(t:Target)=>t.parentId ? roots.get(t.parentId)??t : t
  const selected=all.find(t=>t.id===id)
  const group=filter??targetGroup(selected && root(selected))
  const due=new Set(group==='Due'?all.filter(t=>needsReview(t)).map(root):[])
  const list=all.filter(t=>root(t)===t && (group==='Due'?due.has(t):targetGroup(t)===group))
    .sort((a,b)=>(a.next||'z').localeCompare(b.next||'z')||b.updated.localeCompare(a.updated))
  const t=selected && list.includes(root(selected))?selected:list[0]
  const parent=t?.parentId?roots.get(t.parentId):undefined
  const children=t?all.filter(x=>x.parentId===t.id).sort((a,b)=>a.created.localeCompare(b.created)):[]
  return {list,t,parent,children,group}
}

export function nextReview(horizon:TargetFields['horizon'], day=dayKey()) {
  if (horizon === 'Short') return shiftDay(day,7)
  const d = new Date(day+'T12:00:00')
  const n = d.getDate()
  d.setMonth(d.getMonth()+2,0)
  d.setDate(Math.min(n,d.getDate()))
  return dayKey(d)
}
export function covers(link:TargetLink,path:string) {
  return link.kind === 'folder' ? path.startsWith(link.path+'/') : link.path === path
}
export function relatedNotes(links:TargetLink[],notes:Note[]) {
  const direct = new Set(links.filter(l=>l.kind==='note').map(l=>l.path))
  const folders = links.filter(l=>l.kind==='folder')
  return notes.filter(n=>direct.has(n.path) || folders.some(l=>covers(l,n.path)))
}
export function uniqueLinks(links:TargetLink[]) {
  return [...new Map(links.map(l=>[l.kind+':'+l.path,l])).values()]
}
export function remapTarget(t:TargetData,from:string,to:string,folder:boolean) {
  function move(p:string) {
    return p===from || (folder && p.startsWith(from+'/')) ? to+p.slice(from.length) : p
  }
  return {...t,links:uniqueLinks(t.links.map(l=>({...l,path:move(l.path)}))),
    reviews:t.reviews.map(r=>({...r,evidence:r.evidence.map(e=>({...e,path:move(e.path)}))}))}
}
