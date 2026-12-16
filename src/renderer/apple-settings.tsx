import { useText } from './language.ts'
import { CalendarDays, ListChecks, ChevronDown } from 'lucide-react'
import { createContext, useEffect, useState } from 'react'
import { selectedSources, type AppleKind, type AppleSource } from '../shared/apple.ts'
import { errorMessage } from './forms.tsx'

export type AppleSelection = Record<AppleKind, string[]>
export const AppleSelections = createContext<AppleSelection>({ events: [], reminders: [] })
export const appleKinds = ['events', 'reminders'] as const

export function loadAppleSelection(): AppleSelection {
  return {
    events: selectedSources(localStorage.getItem('meshwork.apple.events')),
    reminders: selectedSources(localStorage.getItem('meshwork.apple.reminders')),
  }
}

export function saveAppleSelection(selection: AppleSelection) {
  for (const kind of appleKinds) {
    const key = 'meshwork.apple.' + kind
    if (selection[kind].length) localStorage.setItem(key, JSON.stringify(selection[kind]))
    else localStorage.removeItem(key)
  }
}

export function AppleSourcePicker({ kind, selection, change }: {
  kind: AppleKind; selection: string[]; change(ids: string[]): void
}) {
  const tr=useText()
  const events = kind === 'events'
  const [sources, setSources] = useState<AppleSource[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function connect() {
    setBusy(true)
    setError('')
    try {
      const list = await window.meshwork.connectApple(kind)
      if (list.length) setSources(list)
      else setError(tr("No available sources."))
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  const available = selection.filter(id => sources?.some(source => source.id === id))
  return <div className="apple-connection">
    <div className="connection-row">
      <span className={'service-icon '+kind}>{events ? <CalendarDays size={19}/> : <ListChecks size={20}/>}</span>
      <div>
        <strong>{events ? tr("Apple Calendar") : tr("Apple Reminders")}</strong>
        <small className="muted">{selection.length ? selection.length + ' ' + tr('selected') : tr("Not connected")}</small>
      </div>
      <button type="button" className="button secondary" disabled={busy} aria-expanded={!!sources}
        onClick={() => sources ? setSources(undefined) : void connect()}>
        {busy ? tr("Loading…") : sources ? tr("Done") : selection.length ? tr("Change sources") : tr("Connect")}
        {!busy && !sources && <ChevronDown size={14}/>}
      </button>
    </div>
    {sources && <fieldset className="apple-picker">
      <legend>{events ? tr("Calendars") : tr("Reminder lists")}</legend>
      <div className="apple-options">
        {sources.map(s => <label key={s.id}>
          <input type="checkbox" checked={selection.includes(s.id)} onChange={e =>
            change(e.target.checked ? [...available, s.id] : available.filter(id => id !== s.id))}/>
          <span>{s.account} · {s.title}{s.writable === false && ' '+tr('(read-only)')}</span>
        </label>)}
      </div>
      <div className="actions">
        <button type="button" className="plan-link" onClick={() => change(sources.map(s => s.id))}>{tr("Select all")}</button>
        <button type="button" className="plan-link" onClick={() => change([])}>{tr("Clear")}</button>
      </div>
    </fieldset>}
    {(sources || error) && selection.length > 0 && <button type="button" className="plan-link disconnect" disabled={busy}
      onClick={() => { change([]); setSources(undefined); setError('') }}>{tr("Disconnect")}</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>
}

export function TaskCalendarSettings({selection,calendar,minutes,enabled,change}:{
  selection:string[]; calendar:string; minutes:number; enabled:boolean
  change(enabled:boolean,calendar:string,minutes:number):void
}) {
  const tr=useText()
  const [sources,setSources]=useState<AppleSource[]>()
  const [error,setError]=useState('')
  useEffect(()=>{
    if (!enabled) return
    let active=true
    setError('')
    setSources(undefined)
    window.meshwork.connectApple('events').then(list=>{
      if (active) setSources(list.filter(s=>s.writable && selection.includes(s.id)))
    },e=>{if (active) setError(errorMessage(e))})
    return ()=>{active=false}
  },[enabled,selection])
  return <div className="task-calendar-settings">
    <label className="checkbox-label">
      <input type="checkbox" checked={enabled} disabled={!selection.length && !enabled}
        onChange={e=>change(e.target.checked,calendar,minutes)}/>
      {tr('Sync scheduled tasks to Apple Calendar')}
    </label>
    {!selection.length && <small className="muted">{tr('Connect and select a writable calendar first.')}</small>}
    {enabled && <>
      <small className="muted">{tr('Includes existing open tasks in this library. Task titles and dates are shared with the calendar. Changes to linked titles and start times sync both ways. Deleting a task removes its event.')}</small>
      <label>{tr('Task calendar')}
        <select required value={sources?.some(s=>s.id===calendar)?calendar:''} onChange={e=>change(true,e.target.value,minutes)}>
          <option value="">{sources ? tr('Choose a writable calendar') : tr('Loading…')}</option>
          {sources?.map(s=><option key={s.id} value={s.id}>{s.account} · {s.title}</option>)}
        </select>
      </label>
      {!sources?.length && sources && <small role="alert">{tr('Connect and select a writable calendar first.')}</small>}
      <label>{tr('Default duration')}
        <select value={minutes} onChange={e=>change(true,calendar,Number(e.target.value))}>
          {[15,30,45,60,90,120].map(m=><option key={m} value={m}>{tr('{} minutes',m)}</option>)}
        </select>
      </label>
      <small className="muted">{tr('Tasks without a time become all-day events. Existing links stay in their original calendar.')}</small>
      {error && <small role="alert">{error}</small>}
    </>}
  </div>
}
