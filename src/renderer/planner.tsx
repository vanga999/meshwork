import { useText } from './language.ts'
import { needsReview } from '../shared/targets.ts'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CheckCheck, Clock3, CircleDashed, Ellipsis, Inbox, CalendarClock, ChevronLeft, ChevronRight, FilePlus2, FileText, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { taskDocumentId, recentNotes, plannerSources, isStandalone, noteTitle, noteLabel, actions, toggleAction, type Library, type Note } from '../shared/library.ts'
import { appleKinds, AppleSelections } from './apple-settings.tsx'
import { monthItems, upcomingDays, type MonthItem } from '../shared/month.ts'
import { useCalendarRange } from './calendar-range.ts'
import { CalendarEditor, type CalendarDraft } from './calendar-editor.tsx'
import { AppleAgenda, useAgenda } from './apple-agenda.tsx'
import { deleteItemBody, inboxFilters, matchesInbox, openInboxCounts, type InboxFilter, movePlan, dayStripStart, pageDayStrip, shiftDay, weekGrid, taskCapture, dayKey, type ItemSource, monthGrid, onDate, outstanding, reschedule, reviewedBody, type Action, type PlannerPage } from '../shared/planner.ts'
import { canReviewTask, type Task } from '../shared/workflow.ts'
import { DialogForm, errorMessage } from './forms.tsx'
import { NoteTagBar } from './note-tag-bar.tsx'
import { tagCounts } from './note-tags.ts'
import './planner.css'

type Row = { note: Note; item: Action }
type Props = {
  recentLimit:number
  icons:Record<string,string>
  syncing:boolean; calendarVersion:number; requestSync():void; syncError:string
  debugMode:boolean
  trashNote(note:Note):Promise<boolean>
  openTarget(id:string):void
  openInbox(): void; quick:string; setQuick(value:string):void; source?: ItemSource; clearSource(): void; draft: string; setDraft(value:string): void
  page: PlannerPage; library?: Library; locked: boolean; error: string; tasks: Task[]
  refresh(): void; openTask(task: Task): void; openNote(note?: Note): void
  delegate?(note: Note, item: Action): Promise<void>
  promote(note:Note,item:Action):Promise<void>
  write(path: string, revision: string | null, content: string): Promise<Note>
}

const dateLabel = (day: string,language:string) => new Date(day+'T12:00:00').toLocaleDateString(language,{ weekday:'long', month:'long', day:'numeric' })

function Upcoming({today,day,items,select,loading,warning}:{
  today:string; day:string; items:Map<string,MonthItem[]>; select(offset:number):void; loading:boolean; warning:string
}) {
  const tr = useText()
  const groups = upcomingDays(today,items)
  return <section className="plan-group upcoming">
    <h3>{tr("Next 7 days")}</h3>
    {groups.map(group => <button key={group.day} aria-pressed={day === group.day} onClick={() => select(group.offset)}>
      <time dateTime={group.day} aria-label={dateLabel(group.day,tr.language)} title={dateLabel(group.day,tr.language)}>
        <strong>{Number(group.day.slice(-2))}</strong>
        {new Date(group.day+'T12:00:00').toLocaleDateString(tr.language,{weekday:'short'})}
      </time>
      <span className="upcoming-list">
        {group.entries.map((entry,index) => <span className="upcoming-item" key={index} data-kind={entry.kind}>
          <i style={{backgroundColor:entry.color}} aria-hidden="true"/>
          <span title={entry.title}>{entry.title}</span>
          {entry.count > 1 && <small>×{entry.count}</small>}
          <small>{entry.time || (entry.kind === 'due' ? tr("Due") : tr("All day"))}</small>
        </span>)}
      </span>
    </button>)}
    {warning && <p role="alert">{warning}</p>}
    {loading ? <p className="muted">{tr("Loading…")}</p> : !groups.length && !warning && <p className="muted">{tr("Nothing scheduled.")}</p>}
  </section>
}

function Month({ day, today, dates, items, select, open, locked }: {
  day:string; today:string; dates:string[]; items:Map<string,MonthItem[]>; locked:boolean; select(day:string):void; open(draft:CalendarDraft):void
}) {
  const tr=useText()
  const range = useCalendarRange(open,locked)
  const first = new Date(day.slice(0,7)+'-01T12:00:00')
  function step(delta: number) {
    const next = new Date(first)
    next.setMonth(first.getMonth()+delta)
    select(dayKey(next))
  }
  return <section className="plan-month">
    <div className="actions"><h2>{first.toLocaleDateString(tr.language,{month:'long',year:'numeric'})}</h2>
      <button className="icon-button" aria-label={tr("Previous month")} onClick={() => step(-1)}><ChevronLeft size={17}/></button>
      <button className="button secondary" onClick={() => select(today)}>{tr("Today")}</button>
      <button className="icon-button" aria-label={tr("Next month")} onClick={() => step(1)}><ChevronRight size={17}/></button>
    </div>
    <div className="plan-grid">
      {[tr("Mon"),tr("Tue"),tr("Wed"),tr("Thu"),tr("Fri"),tr("Sat"),tr("Sun")].map(d => <small key={d}>{d}</small>)}
      {dates.map(key => {
        const entries = items.get(key) ?? []
        const shown = key === day ? entries : entries.slice(0,3)
        const label = (entry:MonthItem) => [entry.time,entry.title,entry.kind === 'due' ? tr("Due") : entry.source].filter(Boolean).join(' · ')
        return <button key={key} {...range(key)} aria-pressed={key === day} aria-label={key}
          aria-current={key === today ? 'date' : undefined} aria-description={entries.map(label).join(', ') || undefined}
          className={key.slice(0,7) !== day.slice(0,7) ? 'outside' : ''} onClick={() => select(key)}
          onDoubleClick={e => {
            const index = (e.target as HTMLElement).closest<HTMLElement>('[data-entry]')?.dataset.entry
            const item = index === undefined ? undefined : entries[Number(index)]
            if (!item && !(e.target as HTMLElement).closest('.month-more')) open({day:key})
            else if (item?.apple?.target && (item.kind === 'events' || item.kind === 'reminders')) open({day:key,kind:item.kind,entry:item.apple})
          }}>
          <time dateTime={key}>{Number(key.slice(-2))}</time>
          {shown.map((entry,i) => <span className="month-item" data-kind={entry.kind} data-all-day={!entry.time && entry.kind === 'events'}
            key={i} data-entry={i} title={label(entry)} style={entry.color ? {'--item-color':entry.color} as React.CSSProperties : undefined}>
            <span>{entry.title}</span>
            {(entry.time || entry.kind === 'due') && <span>{entry.time || tr('Due')}</span>}
          </span>)}
          {shown.length < entries.length && <span className="month-more">+{entries.length-shown.length} {tr('more')}</span>}
        </button>
      })}
    </div>
  </section>
}

function Week({day,rows,select,move,locked,open}: {
  day:string; rows:Row[]; open(draft:CalendarDraft):void; select(day:string):void; move(row:Row,day:string,time:string):void; locked:boolean
}) {
  const tr=useText()
  const range = useCalendarRange(open,locked)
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
      <button className="icon-button" aria-label={tr("Previous week")} onClick={() => select(shiftDay(day,-7))}><ChevronLeft size={17}/></button>
      <button className="button secondary" onClick={() => select(dayKey())}>{tr("Today")}</button>
      <button className="icon-button" aria-label={tr("Next week")} onClick={() => select(shiftDay(day,7))}><ChevronRight size={17}/></button>
    </div>
    <p className="muted">{tr("Drag a plan to an hour or use Schedule in the agenda. Deadlines stay fixed.")}</p>
    <div className="plan-week">
      <div className="week-line"><span/>{days.map(d => <button key={d} {...range(d)} aria-pressed={day === d} onClick={() => select(d)}>
        {new Date(d+'T12:00:00').toLocaleDateString(tr.language,{weekday:'short',day:'numeric'})}</button>)}</div>
      {['any',...Array.from({length:24},(_,i) => String(i).padStart(2,'0'))].map(hour =>
        <div className="week-line" key={hour}>
          <small>{hour === 'any' ? tr("Any") : hour+':00'}</small>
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

const scheduleHours = Array.from({length: 24}, (_, hour) => String(hour).padStart(2, '0'))
const quarterHours = ['00', '15', '30', '45']

function ScheduleDialog({ row: {note,item}, counts, close, write }: { row: Row; counts:[string,number][]; close(): void; write: Props['write'] }) {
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
    await write(note.path,note.revision,reschedule(note.body,item,data,title))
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

export function Planner({ recentLimit, icons, syncing, calendarVersion, requestSync, syncError, debugMode, trashNote, openTarget, openInbox, quick, setQuick, page, source, clearSource, draft, setDraft, library, tasks, openTask, openNote, delegate, write, promote, error, refresh, locked }: Props) {
  const tr=useText()
  const [today,setToday] = useState(() => dayKey())
  const [week,setWeek] = useState(false)
  const [calendarDraft,setCalendarDraft] = useState<CalendarDraft>()
  const [refreshKey,setRefreshKey] = useState(0)
  const [selected,setSelected] = useState(today)
  const [failure,setFailure] = useState('')
  const [deleting,setDeleting] = useState<{row:Row; body:string}>()
  const [editing,setEditing] = useState<Row>()
  const [review,setReview] = useState<{row:Row; summary:string}>()
  const [filter,setFilter] = useState<InboxFilter>('Scheduled')
  const [showDone,setShowDone] = useState(false)
  const [query,setQuery] = useState('')
  const paper = useRef<HTMLElement>(null)
  const [strip,setStrip] = useState({start:0,offset:0,count:12})
  const {start,offset,count} = strip
  function selectDay(next:number) {
    setStrip(current => ({...current,offset:next,start:dayStripStart(current.start,next,current.count)}))
  }
  function resetDay() {
    setStrip(current => ({...current,start:0,offset:0}))
  }
  useEffect(() => {
    if (page !== 'today' || !paper.current) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      const count = width <= 430 ? 7 : width <= 550 ? 9 : 12
      setStrip(current => current.count === count ? current :
        {...current,count,start:dayStripStart(current.start,current.offset,count)})
    })
    observer.observe(paper.current)
    return () => observer.disconnect()
  },[page])
  const [compact,setCompact] = useState(false)
  const day = page === 'calendar' ? selected : shiftDay(today,offset)
  useEffect(() => {
    const timer = setInterval(() => setToday(dayKey()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => { setFailure(''); setQuery(''); setShowDone(false); resetDay() }, [page])
  useEffect(() => {
    if (page !== 'inbox') setFilter('Scheduled')
  }, [page])
  const linkedDocuments = useMemo(()=>new Set(library?.notes.map(n=>taskDocumentId(n.path)).filter(Boolean)),[library])
  const rows = useMemo(() => plannerSources(library).flatMap(note => actions(note.body).map(item => ({note,item}))), [library])
  // A move preserves the action UUID. Never guess between duplicate IDs.
  const actionPaths = useMemo(() => {
    const paths = new Map<string,string | undefined>()
    for (const {note,item} of rows) {
      const id = item.schedule?.id
      if (id) paths.set(id,paths.has(id) ? undefined : note.path)
    }
    return paths
  },[rows])
  const inbox = page === 'inbox'
  const daily = page === 'today'
  const unscheduled = rows.filter(r => !r.item.done && matchesInbox(r.item,'Unscheduled'))
  const recent = useMemo(()=>recentNotes(library?.notes ?? [],recentLimit),[library?.notes,recentLimit])
  const search = query.trim().toLowerCase()
  const results = inbox && !source && search ? rows.filter(({item,note}) => {
    const tags = item.schedule?.tags?.map(tag=>'#'+tag).join(' ') ?? ''
    return [item.text,noteLabel(note,debugMode),tags].join(' ').toLowerCase().includes(search)
  }) : rows
  const counts = openInboxCounts(inbox && !source ? results : [])
  const filtered = results.filter(({item,note}) => {
    if (source) return library?.root === source.root && item.schedule?.id === source.id && (note.path === source.path || actionPaths.get(source.id) === note.path)
    if (inbox) return matchesInbox(item,filter)
    return onDate(item,day) || (daily && day === today && outstanding(item,today))
  }).sort((a,b) => (a.item.schedule?.time ?? '99').localeCompare(b.item.schedule?.time ?? '99'))
  const pending = filtered.filter(r => !r.item.done)
  const done = filtered.filter(r => r.item.done)
  const linkedTasks = useMemo(() => {
    const byId = new Map<string,Task>()
    for (const task of tasks) {
      const ref = task.trigger.kind === 'manual' ? task.trigger.item : undefined
      if (ref && ref.root === library?.root) {
        const key = (actionPaths.get(ref.id) ?? ref.path) + ':' + ref.id
        if (!byId.has(key) || byId.get(key)!.createdAt < task.createdAt) byId.set(key,task)
      }
    }
    return byId
  },[tasks,library?.root,actionPaths])
  const needs = tasks.filter(t => canReviewTask(t) || t.status === 'waiting' || t.approvals.length)
  const running = tasks.filter(t => !needs.includes(t) && ['queued','running'].includes(t.status))
  async function run(action: () => Promise<unknown>) {
    setFailure('')
    try { await action() } catch (e) { setFailure(errorMessage(e)) }
  }
  async function add(text: string, plan?: string, time?:string, due?:string) {
    const {path,body}=taskCapture(text,{id:crypto.randomUUID(),plan,time,due})
    await write(path,null,body)
  }
  function emptyPlan() {
    if (locked) return tr("Updating…")
    if (!inbox) return tr("No plans for this day.")
    if (counts.All > 0) {
      const otherFilter = filter === 'Scheduled' ? 'Unscheduled' : 'Scheduled'
      return <>
        {search ? tr("No matching open items in this view.") : tr("No open items in this view.")}
        <button className="plan-link inbox-next" onClick={() => setFilter(otherFilter)}>
          {otherFilter === 'Unscheduled' ? tr("View unscheduled items") : tr("View scheduled items")} <ChevronRight size={14}/>
        </button>
      </>
    }
    if (!search) return tr("No open items in your inbox.")
    return <>
      {tr("No matching open items.")}
      <button className="plan-link inbox-next" onClick={() => setQuery('')}>{tr("Clear search")}</button>
    </>
  }
  function captureForm(sidebar=false) {
    const value=sidebar ? quick : draft
    const disabled=locked || !library
    return <form className="plan-capture" onSubmit={e=>{
      e.preventDefault()
      if (!value.trim() || disabled) return
      void run(async ()=>{
        await add(value,sidebar || inbox ? undefined : day)
        if (sidebar) { setQuick(''); return }
        if (inbox && filter==='Scheduled') setFilter('Unscheduled')
        setDraft(''); setQuery('')
      })
    }}>
      <Plus size={18}/><input value={value} aria-label={sidebar ? tr("Capture in inbox") : tr("Quick capture")}
        maxLength={2000} disabled={disabled} onChange={e=>(sidebar ? setQuick : setDraft)(e.target.value)}
        placeholder={inbox ? tr("New inbox item") : tr("New task")}/>
      <button type="submit" className="button primary" disabled={!value.trim() || disabled}>{tr("Add")}</button>
    </form>
  }
  function taskGroup(label: string, group: Task[]) {
    if (!group.length) return null
    return <section className="plan-group"><h3>{label} <small>{group.length}</small></h3>
      {group.map(t => <button className="plan-task" key={t.id} onClick={() => openTask(t)}>
        <span>{t.trigger.objective.split('\n')[0]}</span><small>{t.project.name} · {tr(t.status)}</small>
      </button>)}

    </section>
  }
  async function requestDelete(row:Row) {
    const {note,item}=row
    const body=isStandalone(note.path) ? null : deleteItemBody(note.path,note.body,item)
    if (body!==null) setDeleting({row,body})
    else if (await trashNote(note) && source) clearSource()
  }
  function renderRow(row: Row, menuId?:string) {
    const {item,note} = row
    const {plan,time,due,id} = item.schedule ?? {}
    const linked = !!id && linkedDocuments.has(id)
    const latest = id ? linkedTasks.get(note.path+':'+id) : undefined
    const canWrite = latest?.status === 'completed' && latest.trigger.kind === 'manual' && latest.trigger.item?.text === item.text
      && rows.filter(r => r.item.schedule?.id === id).length === 1
    const summary = latest?.attempts.findLast(a => a.status === 'completed' && a.result?.summary)?.result?.summary
    const tag = noteLabel(note,debugMode).split('/')[0].replace(/\.md$/i,'')
    const color = Array.from(tag).reduce((v,c) => v+c.charCodeAt(0),0)%4
    const controls = <>
        {isStandalone(note.path) && linked && <button className="plan-link" disabled={locked}
          onClick={()=>void run(()=>promote(note,item))}><FileText size={13}/>{tr("Open document")}</button>}
        {isStandalone(note.path) && !linked && <button type="button" className="icon-button" title={tr("Create document")}
          aria-label={tr("Create document")} disabled={locked} onClick={()=>void run(()=>promote(note,item))}><FilePlus2 size={17}/></button>}
        {!item.done && <>
          <button className="icon-button" title={tr("Schedule")} aria-label={tr("Schedule")} disabled={locked} onClick={() => setEditing(row)}><CalendarClock size={17}/></button>
          <button className="icon-button" title={delegate ? tr("New task") : tr("Create a project first")} aria-label={tr("New task")} disabled={locked || !delegate}
            onClick={() => delegate && void run(() => delegate(note,item))}><Play size={15}/></button>
        </>}
        <button className="icon-button delete-item" title={tr("Delete item")} aria-label={tr("Delete item")}
          disabled={locked} onClick={() => void run(() => requestDelete(row))}><Trash2 size={15}/></button>
    </>
    return <div className="plan-row" data-late={!!due && due < today && !item.done} key={note.path+':'+item.index}>
      <input type="checkbox" aria-label={item.text} checked={item.done} disabled={locked} onChange={() => void run(() => write(note.path,note.revision,toggleAction(note.body,item)))}/>
      <div className="plan-text">
        <b title={item.text}>{item.text}</b>
        <div className="actions">
          {item.schedule?.tags?.map(label=><small className="task-tag" key={label}>#{label}</small>)}
          {plan && <small><Clock3 size={12}/>{new Date(plan+'T12:00:00').toLocaleDateString(tr.language,{month:'short',day:'numeric'})} {time && <em>{time}</em>}</small>}
          {due && <small className={due < today && !item.done ? 'late' : ''}>{tr("Due")} {due}</small>}
          {!isStandalone(note.path) &&
            <button className="plan-link source-tag" data-color={color} title={noteLabel(note,debugMode)} disabled={locked} onClick={() => openNote(note)}>{tag}</button>}
        </div>
        {latest && <button className="plan-link" onClick={() => openTask(latest)}>{latest.project.name} · {tr(latest.status)} ↗</button>}
        {!item.done && canWrite && summary && <button className="plan-link" disabled={locked} onClick={() => setReview({row,summary})}>{tr("Add reviewed summary")}</button>}
      </div>
      {menuId ? <>
        <button className="icon-button inbox-more" title={tr("Task actions")} aria-label={tr("Task actions for {}",item.text)}
          popoverTarget={menuId}><Ellipsis size={17}/></button>
        <div id={menuId} className="task-row-menu inbox-actions" popover="auto" onClick={e=>e.currentTarget.hidePopover()}>{controls}</div>
      </> : <div className="actions">{controls}</div>}
    </div>
  }
  const selection = useContext(AppleSelections)
  const enabled = !inbox && window.meshwork.platform === 'darwin'
  const refreshApple = () => setRefreshKey(value => value+1)
  useEffect(() => {
    if (!enabled || !(selection.events.length || selection.reminders.length)) return
    const timer = setInterval(() => { if (!document.hidden) refreshApple() },60000)
    window.addEventListener('focus',refreshApple)
    return () => { clearInterval(timer); window.removeEventListener('focus',refreshApple) }
  },[enabled,selection])
  const dates = daily ? Array.from({length:count},(_,i) => shiftDay(today,start+i))
    : page === 'calendar' && !week ? monthGrid(day) : [day]
  // Include day seven even when the narrow strip shows today and only six more days.
  const preview = daily && !compact
  const days = preview && start === 0 ? Math.max(8,count) : dates.length
  const events = useAgenda('events',enabled ? selection.events : [],dates[0],days,refreshKey+calendarVersion)
  const reminders = useAgenda('reminders',enabled ? selection.reminders : [],dates[0],days,refreshKey)
  // Paging can move the strip arbitrarily far away. Keep the preview query bounded.
  const separate = preview && enabled && (start > 1 || start + days < 8)
  const tomorrow = shiftDay(today,1)
  const nextEvents = useAgenda('events',separate ? selection.events : [],tomorrow,7,refreshKey+calendarVersion)
  const nextReminders = useAgenda('reminders',separate ? selection.reminders : [],tomorrow,7,refreshKey)
  const previewEvents = separate ? nextEvents : events
  const previewReminders = separate ? nextReminders : reminders
  const items = useMemo(() => dates.length > 1 ? monthItems(rows,events?.entries ?? [],reminders?.entries ?? []) : new Map<string,MonthItem[]>(),
    [rows,events,reminders,dates.length])
  const previewItems = useMemo(() => separate ? monthItems(rows,nextEvents?.entries ?? [],nextReminders?.entries ?? []) : items,
    [separate,rows,nextEvents,nextReminders,items])
  const apple = enabled && <div className="plan-services">
    {appleKinds.map(kind => selection[kind].length > 0 &&
      <AppleAgenda result={kind === 'events' ? events : reminders} key={kind} kind={kind} day={day} library={library} locked={locked}
        changed={refreshApple} edit={entry => setCalendarDraft({day,kind,entry})} write={write} openNote={openNote}/>)}
  </div>
  return <div className={'planner planner-'+page+(compact && daily ? ' hide-inbox' : '')}>
    <section ref={paper} className="plan-paper">
    <div className="plan-heading">
      <div><h1>{inbox ? tr("Inbox") : !daily ? tr("Calendar") : day === today ? tr("Today") : new Date(day+'T12:00:00').toLocaleDateString(tr.language,{weekday:'long'})}</h1>
        <small>{inbox && !source ? tr("Capture tasks here, then give them a date.") : inbox ? tr("Personal actions") : new Date(day+'T12:00:00').toLocaleDateString(tr.language,{year:'numeric',month:'long',day:'numeric'})}</small>
      </div>
      <div className="actions">
        {page === 'calendar' && <button className="button secondary" disabled={locked} onClick={() => setCalendarDraft({day})}><Plus size={14}/>{tr("New")}</button>}
        <button className="icon-button" disabled={locked} title={tr("Refresh")} aria-label={tr("Refresh")} onClick={() => {setFailure('');setRefreshKey(value=>value+1);refresh()}}><RefreshCw size={14}/></button>
        {page === 'calendar' && <div className="segment plan-mode"><button className={!week ? 'selected' : ''} onClick={() => setWeek(false)}>{tr("Month")}</button>
        <button className={week ? 'selected' : ''} onClick={() => setWeek(true)}>{tr("Week")}</button></div>}
        {daily && <>
          <button className="button secondary" onClick={resetDay}>{tr("Today")}</button>
          <button className="icon-button" aria-label={tr("Previous date range")} onClick={() => setStrip(current => pageDayStrip(current,-1))}><ChevronLeft size={16}/></button>
          <button className="icon-button" aria-label={tr("Next date range")} onClick={() => setStrip(current => pageDayStrip(current,1))}><ChevronRight size={16}/></button>
          {compact && <button className="icon-button" aria-label={tr("Show inbox")} onClick={() => setCompact(false)}><Inbox size={16}/></button>}
        </>}
      </div>
    </div>
    {daily && <>
      <div className="day-strip">
        {dates.map((key,i) => {
          const date = new Date(key+'T12:00:00')
          const hasItems = items.has(key)
          return <button key={key} aria-pressed={key === day} aria-label={dateLabel(key,tr.language)}
            className={hasItems ? 'has-items' : undefined} aria-description={hasItems ? tr("Has scheduled items") : undefined}
            onClick={() => selectDay(start+i)}>
            <strong>{date.getDate()}</strong><span>{date.toLocaleDateString(tr.language,{weekday:'short'})}</span>
          </button>
        })}
      </div>
      <div className="day-summary">
        <strong>{day === today ? tr(new Date().getHours()<12?'Good morning':new Date().getHours()<18?'Good afternoon':'Good evening') : tr("Overview")}</strong>
        <span><CircleDashed size={14}/>{pending.length} {tr('open')}</span>
        <span><CheckCheck size={14}/>{done.length} {tr('done')}</span>
        <span><Inbox size={13}/>{unscheduled.length} {tr("in inbox")}</span>
      </div>
    </>}
    {syncing && syncError && <p role="alert" className="docs-warning">{tr('Task calendar sync')} · {syncError}</p>}
    {(failure || error) && <p role="alert" className="docs-warning">{failure || error}</p>}
    {!!library?.skipped.length && <p className="muted">{library.skipped.length} {tr("files skipped. See Documents for details.")}</p>}
    {page === 'calendar' && <>
      {week ? <Week open={setCalendarDraft} day={day} rows={rows} select={setSelected} locked={locked} move={({note,item},next,time) => void run(async () => {
        await write(note.path,note.revision,movePlan(note.body,item,next,time))
        setSelected(next)
      })}/> : <Month locked={locked} day={day} today={today} dates={dates} items={items} select={setSelected} open={draft => { if (!locked) setCalendarDraft(draft) }}/>}
    </>}
    <div className="plan-list">
        {daily && day===today && library?.targets?.filter(t=>needsReview(t,today)).sort((a,b)=>a.next.localeCompare(b.next)).map(t=>
          <button className="target-reminder" key={t.id} onClick={()=>openTarget(t.id)}>
            <CalendarClock size={16}/> {tr("Review ·")} {t.title}<small>{t.next}</small><ArrowUpRight size={14}/>
          </button>)}
        {source ? <div className="actions">
          <button className="button secondary" onClick={clearSource}>{tr("All inbox items")}</button>
          <small>{tr("Source ·")} {filtered[0] ? noteLabel(filtered[0].note,debugMode) : source.path}</small>
        </div> : captureForm()}
        {inbox && !source && <div className="actions">
          <div className="segment inbox-filters" role="group" aria-label={tr("Open items")}>
            {inboxFilters.map(value => <button key={value} aria-pressed={filter===value}
              className={filter===value?'selected':''} onClick={() => setFilter(value)}>
              {tr(value)} <span className="inbox-count" data-empty={counts[value]===0}>{counts[value]}</span>
            </button>)}
          </div>
          <input type="search" aria-label={tr("Filter actions")} placeholder={tr("Search items and documents")} value={query} onChange={e => setQuery(e.target.value)}/>
        </div>}
        <section className="plan-group">
          {!daily && <h3>{source ? tr("Source item") : inbox ? tr("Open items") : tr("Agenda")} <small>{pending.length}</small></h3>}
          {pending.map(row=>renderRow(row))}
          {source && done.map(row=>renderRow(row))}
          {source && !filtered.length && !locked && <p className="muted">{tr("Source not found. Check the library, file path and item ID.")}</p>}
          {source && filtered.length > 0 && (filtered.length !== 1 || filtered[0].item.text !== source.text) && <p className="muted">{tr("The original item changed or has duplicate IDs. Automatic matching is disabled.")}</p>}
          {!source && !pending.length && <p className="actions muted">{emptyPlan()}</p>}
        </section>
        {!source && !!done.length && <section className="plan-group">
          <button className="plan-link" onClick={() => setShowDone(!showDone)}>{showDone ? tr("Hide") : tr("Show")} {tr('completed')} · {done.length}</button>
          {showDone && done.map(row=>renderRow(row))}
        </section>}
    </div>
    {daily && <>{taskGroup(tr("Needs your attention"),needs)}{taskGroup(tr("In progress"),running)}</>}
    {apple}
    </section>
    {daily && !compact && <aside className="inbox-paper">
      <header><h2>{tr("Inbox")}</h2>
        <button className="icon-button" aria-label={tr("Open inbox")} title={tr("Open inbox")} onClick={()=>openInbox()}><ArrowUpRight size={16}/></button>
        <button className="icon-button" aria-label={tr("Hide inbox")} title={tr("Hide inbox")} onClick={() => setCompact(true)}><ChevronRight size={16}/></button>
      </header>
      {captureForm(true)}
      <section className="plan-group"><h3>{tr("Unscheduled")}</h3>
        {unscheduled.slice(0,8).map((row,index)=>renderRow(row,'inbox-actions-'+index))}
        {!unscheduled.length && <p className="muted">{tr("Your inbox is clear.")}</p>}
        {unscheduled.length > 8 && <button className="plan-link" onClick={() => { setFilter('Unscheduled'); openInbox() }}>{tr("Show all")} {unscheduled.length} {tr('items')}</button>}
      </section>
      <Upcoming today={today} day={day} items={previewItems} select={selectDay}
        loading={enabled && ((selection.events.length > 0 && !previewEvents) || (selection.reminders.length > 0 && !previewReminders))}
        warning={previewEvents?.warning || previewReminders?.warning || ''}/>
      {recent.length > 0 && <section className="plan-group recent-notes"><h3>{tr("Recent notes")}</h3>
        {recent.map(n => <button key={n.path} disabled={locked} title={noteLabel(n)} onClick={() => openNote(n)}>
          {icons[n.path] ?? <FileText size={16}/>}<span>{noteTitle(n,debugMode)}</span>
        </button>)}
      </section>}
    </aside>}
    {calendarDraft && <CalendarEditor syncing={syncing} draft={calendarDraft} task={add} close={() => setCalendarDraft(undefined)} saved={next => {
      setCalendarDraft(undefined)
      if (page === 'calendar') setSelected(next)
      refreshApple()
      requestSync()
    }}/>}
    {deleting && <DialogForm destructive title={tr("Delete item?")} action={tr("Delete")} submitDisabled={locked}
      close={() => setDeleting(undefined)} submit={async () => {
        const {note}=deleting.row
        await write(note.path,note.revision,deleting.body)
        setDeleting(undefined)
        if (source) clearSource()
      }}>
      <strong>{deleting.row.item.text}</strong>
      {debugMode && <p>{tr("This removes the item line from the note and all planner views. Linked tasks are kept.")}</p>}
      {debugMode && <small>{deleting.row.note.path}</small>}
    </DialogForm>}
    {editing && <ScheduleDialog row={editing} counts={tagCounts(rows.map(({item})=>({tags:item.schedule?.tags ?? []})))} write={write} close={() => setEditing(undefined)}/>}
    {review && <DialogForm title={tr("Save reviewed result")} action={tr("Append and complete")} close={() => setReview(undefined)} submit={async () => {
      const {note,item} = review.row
      await write(note.path,note.revision,reviewedBody(note.body,item,review.summary))
      setReview(undefined)
    }}>
      <p>{tr("Append this summary under “")}{review.row.item.text}” in {noteLabel(review.row.note,debugMode)} {tr("and check the item.")}</p>
      <label>{tr("Summary")}<textarea rows={6} required value={review.summary} onChange={e => setReview({...review,summary:e.target.value})}/></label>
    </DialogForm>}
  </div>
}
