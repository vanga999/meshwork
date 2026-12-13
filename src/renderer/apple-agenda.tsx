import { useEffect, useState } from 'react'
import { meetingBody, meetingPath, readAgenda, selectedSources, type AgendaEntry, type AppleKind, type AppleSource } from '../shared/apple.ts'
import type { Library, Note } from '../shared/library.ts'
import { errorMessage } from './forms.tsx'

type Props = {
  kind:AppleKind; day:string; library?:Library; locked:boolean; refreshKey:number
  openNote(note:Note):void
  write(path:string,revision:null,body:string):Promise<Note>
}

export function AppleAgenda({kind,day,library,locked,refreshKey,openNote,write}:Props) {
  const events = kind === 'events'
  const key = 'meshwork.apple.'+kind
  const [selection,select] = useState(() => selectedSources(localStorage.getItem(key)))
  const [draft,setDraft] = useState<string[]>([])
  const [sources,setSources] = useState<AppleSource[]>()
  const [result,setResult] = useState<{key:string; entries:AgendaEntry[]; warning:string}>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [revision,reload] = useState(0)
  const request = JSON.stringify([selection,day,revision,refreshKey])
  const entries = result?.key === request ? result.entries : []

  useEffect(() => {
    if (!selection.length) return
    let active = true
    setError('')
    readAgenda(selection,id => window.meshwork.readApple(kind,id,day)).then(({entries,failures}) => {
      if (!active) return
      const warning = failures.length ? `${failures.length} of ${selection.length} sources unavailable. ${errorMessage(failures[0])}` : ''
      setResult({key:request,entries,warning})
    })
    return () => { active = false }
  },[kind,request])

  async function connect() {
    setBusy(true)
    setError('')
    try {
      const list = await window.meshwork.connectApple(kind)
      setDraft(selection.filter(id => list.some(s => s.id === id)))
      setSources(list)
      if (!list.length) setError('No available sources.')
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  function change(ids:string[]) {
    if (ids.length) localStorage.setItem(key,JSON.stringify(ids))
    else localStorage.removeItem(key)
    select(ids)
    reload(value => value+1)
    setResult(undefined)
    setSources(undefined)
    setError('')
  }
  async function meeting(entry:AgendaEntry) {
    if (!library || locked || busy) return
    setBusy(true)
    try {
      const path = await meetingPath(entry.calendar,entry)
      const existing = library.notes.find(n => n.path === path)
      if (existing) openNote(existing)
      else if (window.confirm('Create a note with the event title and time in your document library? This folder may sync through iCloud.')) {
        openNote(await write(path,null,meetingBody(entry,day)))
      }
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <section className="plan-group apple-agenda">
    <h3>{events ? 'Apple Calendar' : 'Apple Reminders'}{!!selection.length && <small>{selection.length}</small>}</h3>
    <div className="actions">
      {!sources?.length && <button className="plan-link" disabled={busy} title="macOS requests full access. Meshwork reads only the selected sources for this day." onClick={() => void connect()}>{selection.length ? 'Change sources' : 'Connect'}</button>}
      {!!selection.length && <button className="plan-link" disabled={busy} onClick={() => change([])}>Disconnect</button>}
    </div>
    {!!sources?.length && <fieldset className="apple-picker">
      <legend>{events ? 'Calendars' : 'Reminder lists'} · {draft.length} selected</legend>
      <div className="apple-options">
        {sources.map(s => <label key={s.id}>
          <input type="checkbox" checked={draft.includes(s.id)} onChange={e => {
            const checked = e.target.checked
            setDraft(prev => checked ? [...prev,s.id] : prev.filter(id => id !== s.id))
          }}/>
          <span>{s.account} · {s.title}</span>
        </label>)}
      </div>
      <div className="actions">
        <button className="plan-link" onClick={() => setDraft(sources.map(s => s.id))}>Select all</button>
        <button className="plan-link" onClick={() => setDraft([])}>Clear</button>
        <button className="button secondary" onClick={() => setSources(undefined)}>Cancel</button>
        <button className="button primary" disabled={!draft.length} onClick={() => change(draft)}>Apply</button>
      </div>
    </fieldset>}
    {error && <p role="alert">{error}</p>}
    {result?.key === request && result.warning && <p role="alert">{result.warning}</p>}
    {!!selection.length && !error && !entries.length && !result?.warning && <p className="muted">{result?.key === request ? 'Nothing scheduled.' : 'Loading…'}</p>}
    {entries.map(entry => <div className="apple-event" key={JSON.stringify([entry.calendar,entry.id])}>
      <small>{entry.time}{entry.source && ' · '+entry.source}</small>
      <b>{entry.title}</b>
      {events && <button className="plan-link" disabled={busy || !library || locked} onClick={() => void meeting(entry)}>Meeting note ↗</button>}
    </div>)}
  </section>
}
