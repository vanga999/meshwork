import { useText } from './language.ts'
import { useContext, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { AgendaEntry, AppleKind, AppleSource } from '../shared/apple.ts'
import { AppleSelections } from './apple-settings.tsx'
import { DialogForm, errorMessage } from './forms.tsx'

export type CalendarDraft = {day:string; endDay?:string; kind?:AppleKind; entry?:AgendaEntry}
type Repeat = 'none'|'daily'|'weekly'|'monthly'|'yearly'

export function CalendarEditor({syncing,draft,close,saved,task}:{
  syncing:boolean; draft:CalendarDraft; close():void; saved(day:string):void
  task(title:string,day:string,time?:string,due?:string):Promise<void>
}) {
  const tr=useText()
  const selection = useContext(AppleSelections)
  const {entry} = draft
  const [kind,setKind] = useState<AppleKind|'task'>(draft.kind ??
    (selection.events.length ? 'events' : draft.endDay ? 'task' : selection.reminders.length ? 'reminders' : 'task'))
  const [requestId] = useState(() => crypto.randomUUID())
  const [sources,setSources] = useState<AppleSource[]>()
  const [sourceError,setSourceError] = useState('')
  const [calendar,setCalendar] = useState(entry?.calendar ?? '')
  const [title,setTitle] = useState(entry?.title ?? '')
  const [day,setDay] = useState(entry?.startDay ?? draft.day)
  const [endDay,setEndDay] = useState(entry?.endDay ?? draft.endDay ?? draft.day)
  const [allDay,setAllDay] = useState(entry ? !entry.start : !!draft.endDay || kind === 'task')
  const [due,setDue] = useState(draft.endDay ?? '')
  const [reminderDay,setReminderDay] = useState(draft.endDay ?? draft.day)
  const [start,setStart] = useState(entry?.start ?? '09:00')
  const [end,setEnd] = useState(entry?.end ?? '10:00')
  const [repeat,setRepeat] = useState<Repeat>('none')
  const [alert,setAlert] = useState(entry ? '' : '-1')
  const [remove,setRemove] = useState(false)
  const [busy,setBusy] = useState(false)
  const local = kind === 'task'
  const event = kind === 'events'
  const separateReminder = kind === 'reminders' && !!draft.endDay
  const itemDay = separateReminder ? reminderDay : day
  const destination = event ? tr("Apple Calendar") : tr("Apple Reminders")

  useEffect(() => {
    if (entry || kind === 'task' || !selection[kind].length) return
    let active = true
    window.meshwork.connectApple(kind).then(list => {
      if (!active) return
      const writable = list.filter(s => selection[kind].includes(s.id) && s.writable)
      setSources(writable)
      setCalendar(writable[0]?.id ?? '')
    },e => { if (active) setSourceError(errorMessage(e)) })
    return () => { active = false }
  },[kind,selection,entry])

  async function submit() {
    if (busy) return
    setBusy(true)
    try {
      if (local) await task(title.trim(),day,allDay ? undefined : start,due || undefined)
      else {
        if (!selection[kind].includes(calendar)) throw new Error(tr("Choose a connected source."))
        if (entry && !entry.target) throw new Error(tr("This item cannot be modified."))
        if (remove && entry?.target) {
          await window.meshwork.writeApple({operation:'delete',kind,calendar,target:entry.target})
        } else {
          if (event && (endDay < day || (!allDay && endDay === day && end <= start))) throw new Error(tr("End must be after start."))
          const fields = {kind,calendar,title:title.trim(),day:itemDay,start:allDay ? undefined : start,
            endDay:event ? endDay : undefined,end:event && !allDay ? end : undefined,
            repeat:entry?.repeating ? undefined : repeat,alert:alert === '' ? undefined : Number(alert)}
          await window.meshwork.writeApple(entry?.target ? {...fields,operation:'update',target:entry.target} :
            {...fields,operation:'create',requestId})
        }
      }
      saved(remove ? draft.day : itemDay)
    } finally { setBusy(false) }
  }

  const scope = entry?.repeating ? event ? tr("Only this occurrence will change.") : tr("This applies to the repeating reminder and its future repeats.") : ''
  if (remove && entry) return <DialogForm key="delete" title={tr("Delete from Apple?")} destructive action={tr("Delete")} close={() => { if (!busy) setRemove(false) }} submit={submit}>
    <p><strong>{entry.title}</strong> · {draft.day} · {entry.time}</p>
    <p>{entry.source} · {tr('This removes the item from the account and its synced devices.')} {scope}</p>
  </DialogForm>
  return <DialogForm className="calendar-editor" title={entry ? event ? tr("Edit event") : tr("Edit reminder") : tr("New calendar item")}
    action={entry ? tr("Save changes") : local ? tr("Create task") : event ? tr("Create event") : tr("Create reminder")}
    submitDisabled={!title.trim() || (!local && !calendar)} close={() => { if (!busy) close() }} submit={submit}>
    {!entry && <div className="segment">
      {(['events','reminders','task'] as const).map(type => <button key={type} type="button" disabled={busy}
        aria-pressed={kind === type} className={kind === type ? 'selected' : ''} onClick={() => {
          if (kind === type) return
          setKind(type); setCalendar(''); setSources(undefined); setSourceError('')
        }}>{type === 'events' ? tr("Event") : type === 'reminders' ? tr("Reminder") : tr("Task")}</button>)}
    </div>}
    <label>{tr("Title")}<input autoFocus required maxLength={local ? 2000 : 500} value={title} onChange={e => setTitle(e.target.value)}/></label>
    {local ? <small className="muted">{syncing ? tr("Also syncs to Apple Calendar.") : tr("Saved in Meshwork only.")}</small> : entry ? <small>{entry.source} {scope}</small> :
      !selection[kind].length ? <p>{tr("Connect")} {destination} {tr('in Personal settings → Calendar & Reminders first.')}</p> :
      sources?.length ? <label>{event ? tr("Calendar") : tr("Reminder list")}<select value={calendar} onChange={e => setCalendar(e.target.value)}>
        {sources.map(s => <option key={s.id} value={s.id}>{s.account} · {s.title}</option>)}
      </select></label> : <p>{sourceError || (sources ? tr("No writable source selected. Check Personal settings.") : tr("Loading sources…"))}</p>}
    <label className="checkbox-label"><input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)}/>{tr("All day")}</label>
    <div className="calendar-fields">
      <label>{event ? tr("Starts") : local ? tr("Planned date") : tr("Due")}<input type="date" required value={itemDay} onChange={e => {
        const next = e.target.value
        if (separateReminder) return setReminderDay(next)
        if (due && due < next) setDue(next)
        if (endDay === day || endDay < next) setEndDay(next)
        setDay(next)
      }}/></label>
      {!allDay && <label>{tr("Time")}<input type="time" required value={start} onChange={e => setStart(e.target.value)}/></label>}
    </div>
    {local && draft.endDay && <label>{tr("Due date")}<input type="date" min={day} value={due} onChange={e => setDue(e.target.value)}/></label>}
    {event && <div className="calendar-fields">
      <label>{allDay ? tr("Last day") : tr("Ends")}<input type="date" required min={day} value={endDay} onChange={e => setEndDay(e.target.value)}/></label>
      {!allDay && <label>{tr("End time")}<input type="time" required value={end} onChange={e => setEnd(e.target.value)}/></label>}
    </div>}
    {!local && <div className="calendar-fields">
      {!entry?.repeating && <label>{tr("Repeat")}<select value={repeat} onChange={e => setRepeat(e.target.value as Repeat)}>
        <option value="none">{tr("Never")}</option><option value="daily">{tr("Daily")}</option><option value="weekly">{tr("Weekly")}</option>
        <option value="monthly">{tr("Monthly")}</option><option value="yearly">{tr("Yearly")}</option>
      </select></label>}
      <label>{tr("Alert")}<select value={alert} onChange={e => setAlert(e.target.value)}>
        {entry && <option value="">{tr("Keep existing alerts")}</option>}
        <option value="-1">{tr("None")}</option><option value="0">{allDay ? tr("At midnight") : tr("At time")}</option>
        {[5,10,15,30,60,1440].map(m => <option key={m} value={m}>{m === 1440 ? tr('1 day') : m === 60 ? tr('1 hour') : m+' '+tr('minutes')} {tr('before')}</option>)}
      </select></label>
    </div>}
    {!local && <small className="muted">{tr("Changes are saved directly to")} {destination}.</small>}
    {entry && <button type="button" className="button secondary docs-delete" disabled={busy} onClick={() => setRemove(true)}><Trash2 size={14}/>{tr("Delete")} {tr(event ? 'event' : 'reminder')}</button>}
  </DialogForm>
}
