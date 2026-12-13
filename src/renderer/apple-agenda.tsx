import { useEffect, useState } from 'react'
import { meetingBody, meetingPath, readAgenda, type AgendaEntry, type AppleKind } from '../shared/apple.ts'
import type { Library, Note } from '../shared/library.ts'
import { errorMessage } from './forms.tsx'

type Props = {
  kind:AppleKind; selection:string[]; day:string; library?:Library; locked:boolean; refreshKey:number
  openNote(note:Note):void
  write(path:string,revision:null,body:string):Promise<Note>
}

export function AppleAgenda({kind,selection,day,library,locked,refreshKey,openNote,write}:Props) {
  const events = kind === 'events'
  const [result,setResult] = useState<{key:string; entries:AgendaEntry[]; warning:string}>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const request = JSON.stringify([selection,day,refreshKey])
  const entries = result?.key === request ? result.entries : []

  useEffect(() => {
    let active = true
    setError('')
    readAgenda(selection,id => window.meshwork.readApple(kind,id,day)).then(({entries,failures}) => {
      if (!active) return
      const warning = failures.length ? `${failures.length} of ${selection.length} sources unavailable. ${errorMessage(failures[0])}` : ''
      setResult({key:request,entries,warning})
    })
    return () => { active = false }
  },[kind,request])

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

  return <section className={"plan-group apple-agenda "+kind}>
    <h3>{events ? 'Apple Calendar' : 'Apple Reminders'}</h3>
    {error && <p role="alert">{error}</p>}
    {result?.key === request && result.warning && <p role="alert">{result.warning}</p>}
    {!error && !entries.length && !result?.warning && <p className="muted">{result?.key === request ? 'Nothing scheduled.' : 'Loading…'}</p>}
    {entries.map(entry => <div className="apple-event" key={JSON.stringify([entry.calendar,entry.id])}>
      <small>{entry.time}{entry.source && ' · '+entry.source}</small>
      <b>{entry.title}</b>
      {events && <button className="plan-link" disabled={busy || !library || locked} onClick={() => void meeting(entry)}>Meeting note ↗</button>}
    </div>)}
  </section>
}
