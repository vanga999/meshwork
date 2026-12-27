import { useState } from 'react'
import type { Action, Schedule } from '../shared/planner.ts'
import { useText } from './language.ts'
import { DialogForm } from './forms.tsx'
import { NoteTagBar } from './note-tag-bar.tsx'

const scheduleHours = Array.from({length: 24}, (_, hour) => String(hour).padStart(2, '0'))
const quarterHours = ['00', '15', '30', '45']

export function ScheduleDialog({ item, counts, close, save }: {
  item:Action
  counts:[string,number][]
  close():void
  save(data:Schedule,title:string):Promise<void>
}) {
  const tr=useText()
  const [title,setTitle]=useState(item.text)
  const [tags,setTags]=useState(item.schedule?.tags ?? [])
  const [plan, setPlan] = useState(item.schedule?.plan ?? '')
  const [due, setDue] = useState(item.schedule?.due ?? '')
  const [time, setTime] = useState(item.schedule?.time ?? '')
  const [hour, minute] = time.split(':')
  // Keep an existing off-quarter time visible until the user picks another minute.
  const minutes = minute && !quarterHours.includes(minute) ? [...quarterHours, minute].sort() : quarterHours
  return <DialogForm title={tr("Schedule item")} submitDisabled={!title.trim()} action={tr("Save schedule")} close={close} submit={async () => {
    const data = {id:item.schedule?.id ?? crypto.randomUUID(), tags:tags.length ? tags : undefined, plan:plan || undefined, due:due || undefined, time:plan && time || undefined}
    await save(data,title)
    close()
  }}>
    <label>{tr("Title")}<input required maxLength={2000} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <NoteTagBar tags={tags} counts={counts} locked={false} busy={false} change={setTags}/>
    <label>{tr("Plan for")}<input type="date" value={plan} onChange={e => setPlan(e.target.value)}/></label>
    <fieldset className="schedule-time" disabled={!plan}>
      <legend>{tr("Start time")}</legend>
      <select aria-label={tr("Hour")} value={hour} onChange={e => setTime(e.target.value ? `${e.target.value}:${minute ?? '00'}` : '')}>
        <option value="">{tr("No time")}</option>
        {scheduleHours.map(h => <option key={h}>{h}</option>)}
      </select>
      <span aria-hidden="true">:</span>
      <div className="segment" role="group" aria-label={tr("Minute")}>
        {minutes.map(m => <button key={m} type="button" disabled={!hour} aria-pressed={minute === m}
          className={minute === m ? 'selected' : ''} onClick={() => setTime(`${hour}:${m}`)}>{m}</button>)}
      </div>
    </fieldset>
    <label>{tr("Due date")}<input type="date" value={due} onChange={e => setDue(e.target.value)}/></label>
    <button type="button" className="button secondary" onClick={() => { setPlan(''); setDue(''); setTime('') }}>{tr("Clear dates · return to Inbox")}</button>
  </DialogForm>
}
