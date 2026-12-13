import { useEffect, useState } from 'react'
import { meetingBody, meetingPath, type AppleEntry, type AppleKind, type AppleSource } from '../shared/apple.ts'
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
  const [selection,select] = useState(() => localStorage.getItem(key) ?? '')
  const [sources,setSources] = useState<AppleSource[]>()
  const [result,setResult] = useState<{key:string; entries:AppleEntry[]}>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [revision,reload] = useState(0)
  const request = JSON.stringify([selection,day,revision,refreshKey])
  const entries = result?.key === request ? result.entries : []

  useEffect(() => {
    if (!selection) return
    let active = true
    setError('')
    window.meshwork.readApple(kind,selection,day).then(data => {
      if (active) setResult({key:request,entries:data.sort((a,b) => a.time.localeCompare(b.time))})
    },e => { if (active) setError(errorMessage(e)) })
    return () => { active = false }
  },[kind,request])

  async function connect() {
    setBusy(true)
    setError('')
    try {
      const list = await window.meshwork.connectApple(kind)
      setSources(list)
      if (!list.length) setError('No available sources.')
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  function change(id:string) {
    if (id) localStorage.setItem(key,id)
    else localStorage.removeItem(key)
    select(id)
    reload(value => value+1)
    setResult(undefined)
    setSources(undefined)
    setError('')
  }
  async function meeting(entry:AppleEntry) {
    if (!library || locked || busy) return
    setBusy(true)
    try {
      const path = await meetingPath(selection,entry)
      const existing = library.notes.find(n => n.path === path)
      if (existing) openNote(existing)
      else if (window.confirm('Create a note with the event title and time in your document library? This folder may sync through iCloud.')) {
        openNote(await write(path,null,meetingBody(entry,day)))
      }
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <section className="plan-group apple-agenda">
    <h3>{events ? 'Apple Calendar' : 'Apple Reminders'}</h3>
    {!selection && sources && <p className="muted">macOS requests full access. Meshwork only reads {events ? 'events' : 'incomplete reminders due'} on this day from the selected {events ? 'calendar' : 'list'}.</p>}
    <div className="actions">
      <button className="plan-link" disabled={busy} title="macOS requests full access. Meshwork reads only the selected source for this day." onClick={() => void connect()}>{selection ? 'Change source' : 'Connect'}</button>
      {(selection || sources) && <button className="plan-link" disabled={busy} onClick={() => change('')}>Disconnect</button>}
    </div>
    {!!sources?.length && <select aria-label={'Select '+kind} value="" onChange={e => change(e.target.value)}>
      <option value="" disabled>Select {events ? 'calendar' : 'list'}</option>
      {sources.map(s => <option key={s.id} value={s.id}>{s.account} · {s.title}</option>)}
    </select>}
    {error && <p role="alert">{error}</p>}
    {selection && !error && !entries.length && <p className="muted">{result?.key === request ? 'Nothing scheduled.' : 'Loading…'}</p>}
    {entries.map(entry => <div className="apple-event" key={entry.id}>
      <small>{entry.time}</small>
      <b>{entry.title}</b>
      {events && <button className="plan-link" disabled={busy || !library || locked} onClick={() => void meeting(entry)}>Meeting note ↗</button>}
    </div>)}
  </section>
}
