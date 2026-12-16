import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { actions, plannerSources, type Note } from '../shared/library.ts'
import { reschedule, shiftDay, type Action } from '../shared/planner.ts'
import type { TaskCalendar } from '../shared/personal-profile.ts'
import { scanLibrary, writeNote } from './library.ts'
import { taskEvents } from './apple.ts'
import type { SqliteStore } from './store.ts'

const snapshot=z.object({
  key:z.uuid(),localId:z.string().optional(),title:z.string().optional(),day:z.iso.date().optional(),start:z.string().optional(),
  endDay:z.iso.date().optional(),end:z.string().optional(),
  target:z.object({localId:z.string(),revision:z.string(),occurrence:z.number(),originalDay:z.iso.date()}).optional(),
})
type Event=z.infer<typeof snapshot>
type Fields={title:string;day:string;start?:string}
type Link={key:string;calendar:string;path:string;base:Fields;localId?:string;removed?:boolean;duration:number}
type Store=Pick<SqliteStore,'getSetting'|'setSetting'>
const storageKey=(root:string)=>'task-events:'+root
const load=(store:Store,root:string):Record<string,Link>=>JSON.parse(store.getSetting(storageKey(root)) ?? '{}')
const same=(a:Fields,b:Fields)=>a.title===b.title && a.day===b.day && a.start===b.start
const prefix='✅ '

export function interval(fields:Fields,duration:number) {
  if (!fields.start) return {...fields,endDay:fields.day}
  const [h,m]=fields.start.split(':').map(Number)
  const end=h*60+m+duration
  return {...fields,endDay:shiftDay(fields.day,Math.floor(end/1440)),
    end:String(Math.floor(end/60)%24).padStart(2,'0')+':'+String(end%60).padStart(2,'0')}
}

function fields(item:Action):Fields|undefined {
  const day=item.schedule?.plan ?? item.schedule?.due
  if (day) return {day,start:item.schedule?.time,title:(item.done?prefix:'')+item.text}
}

// Only explicit local mutations can authorize removing a calendar event.
// A missing file during a cloud scan is never a deletion signal.
export function recordTaskRemoval(store:Store,root:string,path:string,body?:string) {
  const links=load(store,root)
  const present=new Set(body===undefined ? [] : actions(body).map(item=>item.schedule?.id))
  let changed=false
  for (const [id,link] of Object.entries(links)) {
    const removed=!present.has(id)
    if (link.path!==path || !!link.removed===removed) continue
    link.removed=removed
    changed=true
  }
  if (changed) store.setSetting(storageKey(root),JSON.stringify(links))
}

function pull(note:Note,item:Action,remote:Fields) {
  const done=remote.title.startsWith(prefix)
  const text=(done ? remote.title.slice(prefix.length) : remote.title).trim()
  if (!text || /[\r\n\0]/.test(text)) throw new Error('Use a single-line event title.')
  const schedule=item.schedule!
  const next=!schedule.plan && !remote.start ? {...schedule,due:remote.day}
    : {...schedule,plan:remote.day,time:remote.start}
  return reschedule(note.body,item,next,text,done)
}

export async function syncTaskCalendar(store:Store,config:TaskCalendar,send=taskEvents,active=()=>true) {
  const {root,calendar,minutes}=config
  const links=load(store,root)
  const persist=()=>store.setSetting(storageKey(root),JSON.stringify(links))
  const library=await scanLibrary(root)
  const rows=new Map<string,{note:Note;item:Action}>()
  const duplicates=new Set<string>()
  for (const note of plannerSources(library)) for (const item of actions(note.body)) {
    const id=item.schedule?.id
    if (!id) continue
    if (rows.has(id)) duplicates.add(id)
    rows.set(id,{note,item})
  }
  if (!active()) return {changed:false,refresh:false,errors:[]}
  const lookup=Object.values(links).filter(l=>l.calendar===calendar && l.localId)
    .map(({key,localId})=>({key,localId}))
  const events=lookup.length ? snapshot.array().parse(await send({calendar,taskLinks:lookup})) : []
  const remoteByKey=new Map(events.map(event=>[event.key,event]))
  let changed=false,refresh=false
  const errors:{title:string;message:string}[]=[]
  const ids=new Set([...rows.keys(),...Object.keys(links)])
  for (const id of ids) {
    if (!active()) break
    const row=rows.get(id)
    let link:Link|undefined=links[id]
    const local=row && fields(row.item)
    if (!link && (!local || row?.item.done)) continue
    if (!row && !link?.removed) continue
    try {
      if (duplicates.has(id)) throw new Error('Duplicate task ID. Check the source notes.')
      if (link && link.calendar!==calendar) throw new Error('Linked to another calendar. Select the original calendar to resume.')
      if (local && local.title.length>500) throw new Error('Task title exceeds 500 characters.')
      if (!link && local && row) {
        link=links[id]={calendar,key:randomUUID(),base:local,path:row.note.path,duration:minutes}
        persist()
      }
      if (!link) continue
      if (row && (link.path!==row.note.path || link.removed)) {
        link.path=row.note.path
        link.removed=false
        persist()
      }
      const taskKey=link.key
      let event:Event|undefined=remoteByKey.get(taskKey)
      if (!link.localId) {
        if (!local) { delete links[id]; persist(); continue }
        const result=await send({operation:'create',calendar,taskKey,...interval(link.base,link.duration)})
        event=snapshot.array().parse(result)[0]
        refresh=true
        // A new event may not have a revision yet. Never create it again on that account.
        if (event?.key===taskKey && event.localId) {
          link.localId=event.localId
          persist()
        }
      }
      if (event?.key!==taskKey || !event.target || !event.day || !event.title) {
        throw new Error('Linked event missing or no longer editable. Check Apple Calendar.')
      }
      if (!link.localId) { link.localId=event.target.localId; persist() }
      if (!active()) break
      const remote={day:event.day,start:event.start,title:event.title}
      const command={calendar,taskKey,target:event.target}
      if (!local) {
        if (!same(remote,link.base)) throw new Error('The event also changed. Check both versions.')
        await send({...command,operation:'delete'})
        delete links[id]
        refresh=true
      } else if (same(local,remote)) {
        if (same(local,link.base)) continue
        link.base=local
      } else if (same(remote,link.base)) {
        const unchangedTime=local.day===remote.day && local.start===remote.start
        const dates=unchangedTime ? {...local,endDay:event.endDay,end:event.end} : interval(local,minutes)
        await send({...command,operation:'update',...dates})
        link.base=local
        refresh=true
      } else if (row && same(local,link.base)) {
        const note=row.note
        const body=pull(note,row.item,remote)
        const saved=await writeNote(root,{root,...note,body})
        Object.assign(note,saved)
        link.base=remote
        changed=true
      } else throw new Error('The task and event both changed. Check both versions.')
      persist()
    } catch (error) {
      errors.push({title:local?.title ?? link?.base.title ?? id,message:error instanceof Error ? error.message : String(error)})
    }
  }
  return {changed,refresh,errors}
}
