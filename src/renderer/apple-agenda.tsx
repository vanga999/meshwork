import { useText } from './language.ts'
import { useEffect, useState } from 'react'
import { calendarNoteBody, calendarNotePath, readAgenda, type AgendaEntry, type AppleKind } from '../shared/apple.ts'
import { libraryFolders, type Library, type Note } from '../shared/library.ts'
import { FolderPicker } from './folders.tsx'
import { DialogForm, errorMessage } from './forms.tsx'

type AgendaResult = {key:string; entries:AgendaEntry[]; warning:string}

export function useAgenda(kind:AppleKind, selection:string[], day:string, days:number, refreshKey:number) {
  const tr=useText()
  const [result,setResult] = useState<AgendaResult>()
  const request = JSON.stringify([kind,selection,day,days])
  useEffect(() => {
    if (!selection.length) return
    let active = true
    readAgenda(selection,async id => {
      const entries = await window.meshwork.readApple(kind,id,day,days)
      if (days > 1 && entries.some(entry => !entry.day)) throw new Error(tr("Rebuild the calendar integration with pnpm dev:apple."))
      return entries
    }).then(({entries,failures}) => {
      if (!active) return
      const warning = failures.length ? `${failures.length} ${tr('of')} ${selection.length} ${tr('sources unavailable.')} ${errorMessage(failures[0])}` : ''
      setResult({key:request,entries,warning})
    })
    return () => { active = false }
  },[request,refreshKey])
  return result?.key === request ? result : undefined
}

type Props = {
  kind:AppleKind; result?:AgendaResult; day:string; library?:Library; locked:boolean
  edit(entry:AgendaEntry):void; changed():void
  openNote(note:Note):void
  write(path:string,revision:null,body:string):Promise<Note>
}

export function AppleAgenda({kind,result,day,library,locked,openNote,write,edit,changed}:Props) {
  const tr=useText()
  const events = kind === 'events'
  const [error,setError] = useState('')
  const [pending,setPending] = useState<{entry:AgendaEntry; filename:string; root:string; day:string}>()
  const [destination,setDestination] = useState('Calendar/')
  const [busy,setBusy] = useState(false)
  const [showCompleted,setShowCompleted] = useState(false)
  const matching = result?.entries.filter(entry => !entry.day || entry.day === day) ?? []
  const completed = matching.filter(entry => entry.completed).length
  const entries = matching.filter(entry => showCompleted || !entry.completed)

  async function complete(entry:AgendaEntry) {
    if (!entry.target || busy || locked) return
    setBusy(true)
    setError('')
    try {
      await window.meshwork.writeApple({operation:'complete',kind:'reminders',calendar:entry.calendar,target:entry.target,completed:!entry.completed})
      changed()
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  useEffect(() => setError(''),[day])

  async function eventNote(entry:AgendaEntry) {
    if (!library || locked || busy) return
    setBusy(true)
    setError('')
    try {
      const path = await calendarNotePath(entry.calendar,entry,library.notes)
      const existing = library.notes.find(n => n.path === path)
      if (existing) openNote(existing)
      else {
        setDestination('Calendar/')
        setPending({entry,filename:path.split('/').at(-1)!,root:library.root,day})
      }
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <section className={"plan-group apple-agenda "+kind}>
    {pending && <DialogForm title={tr("New calendar note")} action={tr("Create")} close={() => { if (!busy) setPending(undefined) }} submit={async () => {
      if (locked || library?.root !== pending.root) throw new Error(tr("Library changed. Reopen this event."))
      setBusy(true)
      try {
        const saved = await write(destination+pending.filename,null,calendarNoteBody(pending.entry,pending.day))
        setPending(undefined)
        openNote(saved)
      } finally { setBusy(false) }
    }}>
      <p>{pending.entry.title}</p>
      <FolderPicker folders={[...new Set(['Calendar/',...libraryFolders(library)])]} value={destination} change={setDestination}/>
      <small>{tr("The event title and time will be saved in your library and may sync through iCloud.")}</small>
    </DialogForm>}
    <h3>{events ? tr("Apple Calendar") : tr("Apple Reminders")}</h3>
    {!!completed && <button className="plan-link" onClick={() => setShowCompleted(!showCompleted)}>
      {showCompleted ? tr("Hide") : tr("Show")} {tr('completed')} ({completed})
    </button>}
    {error && <p role="alert">{error}</p>}
    {result?.warning && <p role="alert">{result.warning}</p>}
    {!error && !matching.length && !result?.warning && <p className="muted">{result ? tr("Nothing scheduled.") : tr("Loading…")}</p>}
    {entries.map(entry => <div className="apple-event" key={JSON.stringify([entry.calendar,entry.id])}>
      <small>{entry.time}{entry.source && ' · '+entry.source}</small>
      <div className="apple-event-title">
        {!events && <input type="checkbox" aria-label={(entry.completed ? tr("Reopen")+' ' : tr("Complete")+' ')+entry.title}
          disabled={!entry.target || locked || busy} checked={!!entry.completed} onChange={() => void complete(entry)}/>}
        <b title={entry.title} data-completed={entry.completed}>{entry.title}</b>
        {entry.target && <button className="plan-link" disabled={locked || busy} onClick={() => edit(entry)}>{tr("Edit")}</button>}
        {events && <button className="plan-link" disabled={busy || !library || locked} onClick={() => void eventNote(entry)}>{tr("Note ↗")}</button>}
      </div>
    </div>)}
  </section>
}
