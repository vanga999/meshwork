import { tagList } from './tags.ts'
import { z } from 'zod'

export type PlannerPage = 'today' | 'inbox' | 'calendar'
export const sourceSchema = z.object({
  root: z.string().min(1), path: z.string().min(1), id: z.uuid(), text: z.string().min(1),
})
export type ItemSource = z.infer<typeof sourceSchema>

const schedule = z.object({
  id: z.uuid(),
  tags: tagList.optional(),
  plan: z.iso.date().optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  due: z.iso.date().optional(),
}).strict().refine(value => !value.time || value.plan)
export type Schedule = z.infer<typeof schedule>
export type Action = { index: number; offset: number; done: boolean; text: string; schedule?: Schedule }

export const inboxFilters = ['Scheduled','Unscheduled','All','Completed'] as const
export type InboxFilter = typeof inboxFilters[number]

export function matchesInbox(item:Action, filter:InboxFilter) {
  if (filter === 'Completed') return item.done
  if (item.done) return false
  const scheduled = !!(item.schedule?.plan || item.schedule?.due)
  return filter === 'All' || scheduled === (filter === 'Scheduled')
}

export function inboxCounts(rows: readonly {item: Action}[]) {
  const counts = { Scheduled: 0, Unscheduled: 0, All: 0, Completed: 0 }
  for (const {item} of rows) {
    if (item.done) { counts.Completed++; continue }
    counts[matchesInbox(item,'Scheduled') ? 'Scheduled' : 'Unscheduled']++
    counts.All++
  }
  return counts
}

export function parseItem(value: string) {
  const match = / <!--mw:(\{[^{}]*\})-->\s*$/.exec(value)
  if (match) {
    try {
      const parsed = schedule.safeParse(JSON.parse(match[1]))
      if (parsed.success) return { text: value.slice(0,match.index).trim(), schedule: parsed.data }
    } catch { /* Unrecognized comments belong to the author. */ }
  }
  return { text: value.trim() }
}

function marker(data: Schedule) {
  return ' <!--mw:' + JSON.stringify(schedule.parse(data)).replaceAll('--','\\u002d\\u002d') + '-->'
}

export function inboxPath(day: string, id: string, text: string) {
  const slug = Array.from(text.trim().replace(/[^\p{L}\p{N}_ -]+/gu,' ').replace(/ +/g,' ').trim()).slice(0,32).join('')
  return 'Inbox/' + day + ' ' + (slug || 'Note') + ' ' + id.slice(0,8) + '.md'
}

export function taskCapture(text:string,data:Schedule) {
  return {path:'Inbox/'+data.id+'.mwtask',body:capture(text,data)}
}

export function capture(text: string, data: Schedule) {
  if (!text.trim() || /[\r\n]/.test(text)) throw new Error('Enter one action per line.')
  return '- [ ] ' + text.trim() + marker(data) + '\n'
}

// A null result requests the existing, confirmed Move to Trash flow for a standalone capture.
export function deleteItemBody(path:string, body:string, item:Action):string|null {
  const lines=body.split('\n')
  const line=lines[item.index]
  if (!line || line[item.offset-1]!=='[' || line[item.offset+1]!==']' ||
      parseItem(line.slice(item.offset+2)).text!==item.text) throw new Error('Item changed. Refresh before deleting.')
  lines.splice(item.index,1)
  const remaining=lines.join('\n')
  const day=/^Inbox\/(\d{4}-\d{2}-\d{2}) /.exec(path)?.[1]
  if (!remaining.trim() && day && item.schedule && path===inboxPath(day,item.schedule.id,item.text)) return null
  return remaining
}

export function reschedule(body: string, item: Action, data: Schedule, title=item.text, done=item.done) {
  const lines = body.split('\n')
  const line = lines[item.index]
  const end = item.schedule ? line.lastIndexOf(' <!--mw:') : line.trimEnd().length
  const trailing = line.slice(line.trimEnd().length)
  const text=title.trim()
  if (!text || /[\r\n\0]/.test(text)) throw new Error('Use a single-line task title.')
  const before=title===item.text && done===item.done ? line.slice(0,end)
    : line.slice(0,item.offset)+(done?'x':' ')+'] '+text
  lines[item.index] = before + marker(data) + trailing
  return lines.join('\n')
}

export function dayKey(date = new Date()) {
  return [String(date.getFullYear()).padStart(4,'0'), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-')
}

export function calendarRange(anchor:string, end:string) {
  if (anchor === end) return undefined
  return anchor < end ? {day:anchor,endDay:end} : {day:end,endDay:anchor}
}

export function monthGrid(day: string) {
  const first = new Date(day.slice(0,7)+'-01T12:00:00')
  const offset = (first.getDay()+6)%7
  const days = new Date(first.getFullYear(),first.getMonth()+1,0).getDate()
  const weeks = Math.ceil((offset+days)/7)
  return Array.from({length:weeks*7}, (_,i) => {
    const d = new Date(first)
    d.setDate(1-offset+i)
    return dayKey(d)
  })
}

export function onDate(item: Action, day: string) {
  return item.schedule?.plan === day || item.schedule?.due === day
}

export function outstanding(item: Action, today: string) {
  const { plan, due } = item.schedule ?? {}
  return !item.done && Boolean((due && due < today) || (plan && plan < today))
}

export function reviewedBody(body: string, item: Action, summary: string) {
  const lines = body.split('\n')
  const line = lines[item.index]
  const ending = line.endsWith('\r') ? '\r\n' : '\n'
  const completed = line.slice(0,item.offset) + 'x' + line.slice(item.offset+1)
  const quote = summary.trim().split(/\r?\n/).map(s => '> ' + s).join(ending)
  lines[item.index] = completed.replace(/\r$/, '') + ending + '> **Reviewed**' + ending + quote + (line.endsWith('\r') ? '\r' : '')
  return lines.join('\n')
}

export function dayStripStart(start:number,selected:number,count:number) {
  return Math.max(selected-count+1,Math.min(start,selected))
}

export function pageDayStrip(strip:{start:number;offset:number;count:number},direction:-1|1) {
  const delta = direction * strip.count
  return {...strip,start:strip.start+delta,offset:strip.offset+delta}
}

export function shiftDay(day:string, offset:number) {
  const date = new Date(day+'T12:00:00')
  date.setDate(date.getDate()+offset)
  return dayKey(date)
}

export function weekGrid(day:string) {
  const index = (new Date(day+'T12:00:00').getDay()+6)%7
  return Array.from({length:7},(_,i) => shiftDay(day,i-index))
}

export function movePlan(body:string, item:Action, day:string, time:string) {
  if (!item.schedule?.plan || item.done) throw new Error('Only open plans can be moved.')
  return reschedule(body,item,{...item.schedule,plan:day,time:time || undefined})
}
