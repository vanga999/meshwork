import { actions, type Note } from './library.ts'
import { onDate, outstanding } from './planner.ts'
import type { AppleEntry } from './apple.ts'

export const panelSize = {width:432,height:292}

export function notchBounds({x,y,width}:{x:number;y:number;width:number}) {
  return {x:x+Math.round((width-panelSize.width)/2),y,...panelSize}
}

export function hoverState(open:boolean, inside:boolean, elapsed:number) {
  if (inside === open) return open
  return elapsed >= (inside ? 160 : 420) ? inside : open
}

export function todayActions(notes:Note[], day:string) {
  return notes.flatMap(note => actions(note.body)
    .filter(item => !item.done && (onDate(item,day) || outstanding(item,day)))
    .map(item => ({note,item})))
    .sort((a,b) => (a.item.schedule?.time ?? '99').localeCompare(b.item.schedule?.time ?? '99'))
    .slice(0,2)
}

export function nextEvent(entries:AppleEntry[], day:string, now:string) {
  const today = entries.filter(e => !e.day || e.day === day)
  return today.find(e => (e.start ?? e.time.slice(0,5)) >= now && e.time !== 'All day')
    ?? today.find(e => e.time === 'All day')
}
