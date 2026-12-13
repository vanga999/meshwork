import { useText } from './language.ts'
import { CalendarDays, ListChecks, ChevronDown } from 'lucide-react'
import { createContext, useState } from 'react'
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
