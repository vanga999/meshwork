import { z } from 'zod'

const kind = z.enum(['events','reminders'])
const identifier = z.string().min(1).max(1024)
export const appleQuery = z.discriminatedUnion('connect',[
  z.object({kind,connect:z.literal(true)}),
  z.object({kind,connect:z.literal(false),calendar:identifier,day:z.iso.date(),days:z.number().int().min(1).max(42).optional()}),
])
export const appleSources = z.array(z.object({id:identifier,title:z.string(),account:z.string(),writable:z.boolean().optional()}))
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const target = z.object({localId:identifier,revision:z.string().min(1),originalDay:z.iso.date(),occurrence:z.number().optional()}).strict()
export const appleEntries = z.array(z.object({
  id:z.string().min(1),title:z.string(),time:z.string(),source:z.string().optional(),day:z.iso.date().optional(),
  color:z.string().regex(/^#[0-9a-f]{6}$/i).optional(),target:target.optional(),repeating:z.boolean().optional(),
  completed:z.boolean().optional(),startDay:z.iso.date().optional(),endDay:z.iso.date().optional(),
  start:clock.optional(),end:clock.optional(),
}))

const destination = z.object({kind,calendar:identifier})
const fields = destination.extend({
  title:z.string().trim().min(1).max(500),day:z.iso.date(),start:clock.optional(),endDay:z.iso.date().optional(),end:clock.optional(),
  repeat:z.enum(['none','daily','weekly','monthly','yearly']).optional(),
  alert:z.number().int().min(-1).max(10080).optional(),
})
export const appleWrite = z.discriminatedUnion('operation',[
  fields.extend({operation:z.literal('create'),requestId:z.uuid()}).strict(),
  fields.extend({operation:z.literal('update'),target}).strict(),
  destination.extend({operation:z.literal('delete'),target}).strict(),
  destination.extend({operation:z.literal('complete'),kind:z.literal('reminders'),target,completed:z.boolean()}).strict(),
]).superRefine((value,ctx) => {
  const reject = (message:string) => ctx.addIssue({code:'custom',message})
  if ('target' in value && (value.kind === 'events') !== (value.target.occurrence !== undefined)) reject('Invalid item reference.')
  if (value.operation === 'delete' || value.operation === 'complete') return
  if (value.kind === 'reminders') {
    if (value.end || value.endDay) reject('A reminder has a single due date.')
  } else if (!value.endDay || !!value.start !== !!value.end || value.endDay < value.day ||
    (value.day === value.endDay && value.start && value.end && value.end <= value.start)) reject('End must be after start.')
})
export type AppleWrite = z.infer<typeof appleWrite>

export type AppleKind = z.infer<typeof kind>
export type AppleEntry = z.infer<typeof appleEntries>[number]
export type AppleSource = z.infer<typeof appleSources>[number]
export interface AppleApi {
  writeApple(input:AppleWrite):Promise<void>
  connectApple(kind:AppleKind):Promise<AppleSource[]>
  readApple(kind:AppleKind,calendar:string,day:string,days?:number):Promise<AppleEntry[]>
}

async function occurrenceKey(calendar:string, id:string) {
  const bytes = new TextEncoder().encode(JSON.stringify([calendar,id]))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('')
}

export async function calendarNotePath(calendar:string, entry:AppleEntry, notes:readonly {path:string}[] = []) {
  // EventKit calendar identifiers are local to the device. Preserve old files in place.
  const legacy = await occurrenceKey(calendar,entry.id)
  const portable = entry.source ? await occurrenceKey(entry.source,entry.id) : legacy
  const existing = (key:string) => notes.filter(n => n.path.split('/').at(-1) === key+'.md')
  const old = existing(legacy)
  if (portable !== legacy && old.length && existing(portable).length) throw new Error('Multiple notes match this event. Check your library.')
  const key = old.length ? legacy : portable
  const path = 'Calendar/'+key+'.md'
  const matches = existing(key)
  if (matches.length > 1 && !matches.some(n => n.path === path)) throw new Error('Multiple notes match this event. Check your library.')
  return matches.length === 1 ? matches[0].path : path
}

export function calendarNoteBody(entry:AppleEntry, day:string) {
  return '# '+entry.title.replace(/[\r\n]+/g,' ')+'\n\n'+day+' · '+entry.time+'\n\n## Notes\n\n## Action items\n\n- [ ] \n'
}

// Legacy versions stored one unquoted identifier under the same preference key.
export function selectedSources(raw:string | null):string[] {
  if (!raw) return []
  if (!raw.startsWith('[')) return [raw]
  try {
    return [...new Set(z.array(identifier).parse(JSON.parse(raw)))]
  } catch { return [] }
}

export type AgendaEntry = AppleEntry & { calendar:string }

export async function readAgenda(ids:string[], read:(id:string) => Promise<AppleEntry[]>) {
  const results = await Promise.allSettled(ids.map(async calendar =>
    (await read(calendar)).map(entry => ({...entry,calendar}))))
  const entries = results.flatMap(result => result.status === 'fulfilled' ? result.value : [])
  const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : [])
  const time = (entry:AppleEntry) => entry.time === 'All day' ? '' : entry.time
  entries.sort((a,b) => time(a).localeCompare(time(b)))
  return {entries, failures}
}
