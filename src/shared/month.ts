import type { AgendaEntry, AppleKind } from './apple.ts'
import type { Action } from './planner.ts'

export type MonthItem = {
  kind:AppleKind | 'plan' | 'due'
  title:string
  time:string
  color?:string
  source?:string
  apple?:AgendaEntry
}

export function monthItems(rows:{item:Action}[], events:AgendaEntry[], reminders:AgendaEntry[]) {
  const byDay = new Map<string,MonthItem[]>()
  function add(day:string,entry:MonthItem) {
    const list = byDay.get(day) ?? []
    list.push(entry)
    byDay.set(day,list)
  }
  function addApple(kind:AppleKind, entries:AgendaEntry[]) {
    for (const apple of entries) {
      if (apple.completed) continue
      const {day,title,time,color,source} = apple
      if (day) add(day,{kind,apple,title,time:time === 'All day' ? '' : time.slice(0,5),color,source})
    }
  }
  addApple('events',events)
  addApple('reminders',reminders)
  for (const {item} of rows) {
    if (item.done || !item.schedule) continue
    const {plan,due,time} = item.schedule
    if (plan) add(plan,{kind:'plan',title:item.text,time:time ?? ''})
    if (due && due !== plan) add(due,{kind:'due',title:item.text,time:''})
  }
  for (const entries of byDay.values()) entries.sort((a,b) => a.time.localeCompare(b.time))
  return byDay
}
