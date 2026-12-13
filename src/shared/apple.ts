import { z } from 'zod'

const kind = z.enum(['events','reminders'])
const identifier = z.string().min(1).max(1024)
export const appleQuery = z.discriminatedUnion('connect',[
  z.object({kind,connect:z.literal(true)}),
  z.object({kind,connect:z.literal(false),calendar:identifier,day:z.iso.date()}),
])
export const appleSources = z.array(z.object({id:identifier,title:z.string(),account:z.string()}))
export const appleEntries = z.array(z.object({id:z.string().min(1),title:z.string(),time:z.string(),source:z.string().optional()}))

export type AppleKind = z.infer<typeof kind>
export type AppleEntry = z.infer<typeof appleEntries>[number]
export type AppleSource = z.infer<typeof appleSources>[number]
export interface AppleApi {
  connectApple(kind:AppleKind):Promise<AppleSource[]>
  readApple(kind:AppleKind,calendar:string,day:string):Promise<AppleEntry[]>
}

export async function meetingPath(calendar:string, entry:AppleEntry) {
  const bytes = new TextEncoder().encode(JSON.stringify([calendar,entry.id]))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const key = Array.from(hash.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('')
  return 'Meetings/'+key+'.md'
}

export function meetingBody(entry:AppleEntry, day:string) {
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
