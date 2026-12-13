import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, ChevronLeft, ChevronRight, FileText, Play, Plus, RefreshCw } from 'lucide-react'
import { actions, toggleAction, type Library, type Note } from '../shared/library.ts'
import { AppleAgenda } from './apple-agenda.tsx'
import { movePlan, shiftDay, weekGrid, capture, dayKey, inboxPath, type ItemSource, monthGrid, onDate, outstanding, reschedule, reviewedBody, type Action, type PlannerPage } from '../shared/planner.ts'
import { canReviewTask, type Task } from '../shared/workflow.ts'
import { DialogForm, errorMessage } from './forms.tsx'
import './planner.css'

type Row = { note: Note; item: Action }
type Props = {
  source?: ItemSource; clearSource(): void; draft: string; setDraft(value:string): void
  page: PlannerPage; library?: Library; locked: boolean; error: string; tasks: Task[]
  refresh(): void; openTask(task: Task): void; openNote(note?: Note): void
  delegate?(note: Note, item: Action): Promise<void>
  write(path: string, revision: string | null, content: string): Promise<Note>
}

const dateLabel = (day: string) => new Date(day+'T12:00:00').toLocaleDateString(undefined,{ weekday:'long', month:'long', day:'numeric' })

function Month({ day, today, rows, select }: { day: string; today: string; rows: Row[]; select(day: string): void }) {
  const first = new Date(day.slice(0,7)+'-01T12:00:00')
  function step(delta: number) {
    const next = new Date(first)
    next.setMonth(first.getMonth()+delta)
    select(dayKey(next))
  }
  const counts = new Map<string,number>()
  for (const {item} of rows) {
    if (item.done) continue
    for (const key of new Set([item.schedule?.plan, item.schedule?.due])) {
      if (key) counts.set(key,(counts.get(key) ?? 0)+1)
    }
  }
  return <section className="plan-month">
    <div className="actions"><h2>{first.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</h2>
      <button className="icon-button" aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft size={17}/></button>
      <button className="button secondary" onClick={() => select(today)}>Today</button>
      <button className="icon-button" aria-label="Next month" onClick={() => step(1)}><ChevronRight size={17}/></button>
    </div>
    <div className="plan-grid">
      {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => <small key={d}>{d}</small>)}
      {monthGrid(day).map(key => <button key={key} aria-pressed={key === day} aria-label={key}
        className={key === today ? 'now' : key.slice(0,7) !== day.slice(0,7) ? 'outside' : ''} onClick={() => select(key)}>
        {Number(key.slice(-2))}{counts.has(key) && <span>{counts.get(key)}</span>}
      </button>)}
    </div>
  </section>
}

function Week({day,rows,select,move,locked}: {
  day:string; rows:Row[]; select(day:string):void; move(row:Row,day:string,time:string):void; locked:boolean
}) {
  const days = weekGrid(day)
  const [drag,setDrag] = useState<Row>()
  const slots = new Map<string,Row[]>()
  for (const row of rows) {
    const plan = row.item.schedule?.plan
    if (!plan || !days.includes(plan) || row.item.done) continue
    const key = plan+'-'+(row.item.schedule?.time?.slice(0,2) ?? 'any')
    const list = slots.get(key) ?? []
    list.push(row)
    slots.set(key,list)
  }
  return <section className="plan-month">
    <div className="actions"><h2>{days[0]} – {days[6]}</h2>
      <button className="icon-button" aria-label="Previous week" onClick={() => select(shiftDay(day,-7))}><ChevronLeft size={17}/></button>
      <button className="button secondary" onClick={() => select(dayKey())}>Today</button>
      <button className="icon-button" aria-label="Next week" onClick={() => select(shiftDay(day,7))}><ChevronRight size={17}/></button>
    </div>
    <p className="muted">Drag a plan to an hour or use Schedule in the agenda. Deadlines stay fixed.</p>
    <div className="plan-week">
      <div className="week-line"><span/>{days.map(d => <button key={d} aria-pressed={day === d} onClick={() => select(d)}>
        {new Date(d+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',day:'numeric'})}</button>)}</div>
      {['any',...Array.from({length:24},(_,i) => String(i).padStart(2,'0'))].map(hour =>
        <div className="week-line" key={hour}>
          <small>{hour === 'any' ? 'Any' : hour+':00'}</small>
          {days.map(d => <div key={d} className="week-cell" onDragOver={e => {
            if (drag && !locked) e.preventDefault()
          }} onDrop={e => {
            e.preventDefault()
            if (!drag || locked) return
            move(drag,d,hour === 'any' ? '' : hour+':00')
            setDrag(undefined)
          }}>
            {slots.get(d+'-'+hour)?.map(row => <button key={row.note.path+':'+row.item.index} draggable={!locked}
              title={row.item.text} onClick={() => select(d)}
              onDragStart={e => { e.dataTransfer.setData('application/x-meshwork-plan','move'); setDrag(row) }}
              onDragEnd={() => setDrag(undefined)}>{row.item.schedule?.time} {row.item.text}</button>)}
          </div>)}
        </div>)}
    </div>
  </section>
}

function ScheduleDialog({ row: {note,item}, day, close, write }: { row: Row; day: string; close(): void; write: Props['write'] }) {
  const [plan, setPlan] = useState(item.schedule?.plan ?? (item.schedule?.due ? '' : day))
  const [due, setDue] = useState(item.schedule?.due ?? '')
  const [time, setTime] = useState(item.schedule?.time ?? '')
  return <DialogForm title="Schedule item" action="Save schedule" close={close} submit={async () => {
    const data = {id:item.schedule?.id ?? crypto.randomUUID(), plan:plan || undefined, due:due || undefined, time:plan && time || undefined}
    await write(note.path,note.revision,reschedule(note.body,item,data))
    close()
  }}>
    <p>{item.text}</p>
    <label>Plan for<input type="date" value={plan} onChange={e => setPlan(e.target.value)}/></label>
    <label>Start time<input type="time" disabled={!plan} value={time} onChange={e => setTime(e.target.value)}/></label>
    <label>Due date<input type="date" value={due} onChange={e => setDue(e.target.value)}/></label>
    <button type="button" className="button secondary" onClick={() => { setPlan(''); setDue(''); setTime('') }}>Clear dates · return to Inbox</button>
  </DialogForm>
}

export function Planner({ page, source, clearSource, draft, setDraft, library, tasks, openTask, openNote, delegate, write, error, refresh, locked }: Props) {
  const [today,setToday] = useState(() => dayKey())
  const [week,setWeek] = useState(false)
  const [refreshKey,setRefreshKey] = useState(0)
  const [selected,setSelected] = useState(today)
  const [failure,setFailure] = useState('')
  const [editing,setEditing] = useState<Row>()
  const [review,setReview] = useState<{row:Row; summary:string}>()
  const [all,setAll] = useState(false)
  const [showDone,setShowDone] = useState(false)
  const [query,setQuery] = useState('')
  const day = page === 'calendar' ? selected : today
  useEffect(() => {
    const timer = setInterval(() => setToday(dayKey()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => { setFailure(''); setQuery(''); setAll(false); setShowDone(false) }, [page])
  const rows = useMemo(() => library?.notes.flatMap(note => actions(note.body).map(item => ({note,item}))) ?? [], [library])
  const inbox = page === 'inbox'
  const filtered = rows.filter(({item,note}) => {
    if (source) return library?.root === source.root && note.path === source.path && item.schedule?.id === source.id
    if (inbox) return (all || (!item.schedule?.plan && !item.schedule?.due)) && (item.text+' '+note.path).toLowerCase().includes(query.trim().toLowerCase())
    return onDate(item,day) || (page === 'today' && outstanding(item,today))
  }).sort((a,b) => (a.item.schedule?.time ?? '99').localeCompare(b.item.schedule?.time ?? '99'))
  const pending = filtered.filter(r => !r.item.done)
  const done = filtered.filter(r => r.item.done)
  const linkedTasks = useMemo(() => {
    const byId = new Map<string,Task>()
    for (const task of tasks) {
      const ref = task.trigger.kind === 'manual' ? task.trigger.item : undefined
      if (ref && ref.root === library?.root) {
        const key = ref.path + ':' + ref.id
        if (!byId.has(key) || byId.get(key)!.createdAt < task.createdAt) byId.set(key,task)
      }
    }
    return byId
  },[tasks,library?.root])
  const needs = tasks.filter(t => canReviewTask(t) || t.status === 'waiting' || t.approvals.length)
  const running = tasks.filter(t => !needs.includes(t) && ['queued','running'].includes(t.status))
  async function run(action: () => Promise<unknown>) {
    setFailure('')
    try { await action() } catch (e) { setFailure(errorMessage(e)) }
  }
  function taskGroup(label: string, group: Task[]) {
    return <section className="plan-group"><h3>{label} <small>{group.length}</small></h3>
      {group.map(t => <button className="plan-task" key={t.id} onClick={() => openTask(t)}>
        <span>{t.trigger.objective.split('\n')[0]}</span><small>{t.project.name} · {t.status}</small>
      </button>)}
      {!group.length && <p className="muted">Nothing here right now.</p>}
    </section>
  }
  function renderRow(row: Row) {
    const {item,note} = row
    const {plan,time,due,id} = item.schedule ?? {}
    const latest = id ? linkedTasks.get(note.path+':'+id) : undefined
    const canWrite = latest?.status === 'completed' && latest.trigger.kind === 'manual' && latest.trigger.item?.text === item.text
      && rows.filter(r => r.item.schedule?.id === id).length === 1
    const summary = latest?.attempts.findLast(a => a.status === 'completed' && a.result?.summary)?.result?.summary
    return <div className="plan-row" key={note.path+':'+item.index}>
      <input type="checkbox" aria-label={item.text} checked={item.done} disabled={locked} onChange={() => void run(() => write(note.path,note.revision,toggleAction(note.body,item)))}/>
      <div className="plan-text">
        <b>{item.text}</b>
        <div className="actions">
          {plan && <small>{plan === today ? 'Today' : plan}{time && ' · '+time}</small>}
          {due && <small className={due < today && !item.done ? 'late' : ''}>Due {due}</small>}
          <button className="plan-link" disabled={locked} onClick={() => openNote(note)}><FileText size={12}/>{note.path}</button>
        </div>
        {latest && <button className="plan-link" onClick={() => openTask(latest)}>{latest.project.name} · {latest.status} ↗</button>}
        {!item.done && canWrite && summary && <button className="plan-link" disabled={locked} onClick={() => setReview({row,summary})}>Add reviewed summary</button>}
      </div>
      {!item.done && <div className="actions">
        <button className="icon-button" title="Schedule" aria-label="Schedule" disabled={locked} onClick={() => setEditing(row)}><CalendarClock size={17}/></button>
        <button className="icon-button" title={delegate ? 'New task' : 'Create a project first'} aria-label="New task" disabled={locked || !delegate}
          onClick={() => delegate && void run(() => delegate(note,item))}><Play size={15}/></button>
      </div>}
    </div>
  }
  return <div className="planner">
    <div className="plan-heading">
      <div><small>{inbox ? 'Personal actions' : day.slice(0,4)}</small><h1>{inbox ? 'Inbox' : dateLabel(day)}</h1></div>
      <div className="actions">
        <button className="icon-button" disabled={locked} title="Refresh" aria-label="Refresh" onClick={() => {setFailure('');setRefreshKey(value=>value+1);refresh()}}><RefreshCw size={16}/></button>
        <button className="button secondary" onClick={() => openNote()}><FileText size={15}/>Documents</button>
      </div>
    </div>
    {(failure || error) && <p role="alert" className="docs-warning">{failure || error}</p>}
    {!!library?.skipped.length && <p className="muted">{library.skipped.length} files skipped. See Documents for details.</p>}
    {page === 'calendar' && <>
      <div className="segment plan-mode"><button className={!week ? 'selected' : ''} onClick={() => setWeek(false)}>Month</button>
        <button className={week ? 'selected' : ''} onClick={() => setWeek(true)}>Week</button></div>
      {week ? <Week day={day} rows={rows} select={setSelected} locked={locked} move={({note,item},next,time) => void run(async () => {
        await write(note.path,note.revision,movePlan(note.body,item,next,time))
        setSelected(next)
      })}/> : <Month day={day} today={today} rows={rows} select={setSelected}/>}
    </>}
    <div className="plan-columns">
      <section>
        {source ? <div className="actions">
          <button className="button secondary" onClick={clearSource}>All inbox items</button>
          <small>Source · {source.path}</small>
        </div> : <form className="plan-capture" onSubmit={e => {
          e.preventDefault()
          if (!draft.trim() || locked || !library) return
          void run(async () => {
            const id = crypto.randomUUID()
            const path = inboxPath(today,id,draft)
            await write(path,null,capture(draft,{id,plan:inbox ? undefined : day}))
            setDraft(''); setQuery('')
          })
        }}>
          <input value={draft} aria-label="Quick capture" maxLength={2000} disabled={locked || !library} onChange={e => setDraft(e.target.value)}
            placeholder={inbox ? 'Capture a new item…' : 'Add a plan for '+day+'…'}/>
          <button className="button primary" disabled={!draft.trim() || locked || !library}><Plus size={16}/>Add</button>
        </form>}
        {inbox && !source && <div className="actions">
          <div className="segment"><button className={!all?'selected':''} onClick={() => setAll(false)}>Unscheduled</button>
            <button className={all?'selected':''} onClick={() => setAll(true)}>All items</button></div>
          <input type="search" aria-label="Filter actions" placeholder="Search items and documents" value={query} onChange={e => setQuery(e.target.value)}/>
        </div>}
        <section className="plan-group">
          <h3>{source ? 'Source item' : inbox ? 'Open items' : 'Agenda'} <small>{pending.length}</small></h3>
          {pending.map(renderRow)}
          {source && done.map(renderRow)}
          {source && !filtered.length && !locked && <p className="muted">Source not found. Check the library, file path and item ID.</p>}
          {source && filtered.length > 0 && (filtered.length !== 1 || filtered[0].item.text !== source.text) && <p className="muted">The original item changed or has duplicate IDs. Automatic matching is disabled.</p>}
          {!source && !pending.length && <p className="muted">{locked ? 'Updating…' : inbox ? 'No open items in this view.' : 'Nothing planned. Add an item above.'}</p>}
        </section>
        {!source && !!done.length && <section className="plan-group">
          <button className="plan-link" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} completed · {done.length}</button>
          {showDone && done.map(renderRow)}
        </section>}
      </section>
      <aside>{page === 'today' ? <>{taskGroup('Needs your attention',needs)}{taskGroup('In progress',running)}</> :
        <section className="plan-group"><h3>{source ? 'Review and save' : inbox ? 'Organize your inbox' : 'Personal calendar'}</h3>
          <p className="muted">{source ? 'After marking the task complete, you can save the latest reviewed summary to the original item here.' : inbox ? 'Schedule an item to move it to your calendar. Open its source to edit the text.' : 'Counts include open plans and deadlines in your Markdown library. Select a day to see its agenda.'}</p>
          {!delegate && <p className="muted">Create a project to delegate an item.</p>}
        </section>}
        {!inbox && window.meshwork.platform === 'darwin' && (['events','reminders'] as const).map(kind =>
          <AppleAgenda key={kind} kind={kind} day={day} library={library} locked={locked}
            refreshKey={refreshKey} write={write} openNote={openNote}/>)}
      </aside>
    </div>
    {editing && <ScheduleDialog row={editing} day={day} write={write} close={() => setEditing(undefined)}/>}
    {review && <DialogForm title="Save reviewed result" action="Append and complete" close={() => setReview(undefined)} submit={async () => {
      const {note,item} = review.row
      await write(note.path,note.revision,reviewedBody(note.body,item,review.summary))
      setReview(undefined)
    }}>
      <p>Append this summary under “{review.row.item.text}” in {review.row.note.path} and check the item.</p>
      <label>Summary<textarea rows={6} required value={review.summary} onChange={e => setReview({...review,summary:e.target.value})}/></label>
    </DialogForm>}
  </div>
}
