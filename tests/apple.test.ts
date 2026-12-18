import { monthItems, upcomingDays } from '../src/shared/month.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readAgenda, selectedSources, appleQuery, appleEntries, calendarNotePath, calendarNoteBody } from '../src/shared/apple.ts'
import { actions, noteTitle, noteFolder, setCalendarTitle, noteLabel } from '../src/shared/library.ts'
import { capture, movePlan, weekGrid } from '../src/shared/planner.ts'

test('Apple queries require an explicit connection or a source and calendar day', () => {
  assert.equal(appleQuery.safeParse({kind:'events',connect:true}).success,true)
  const read = {kind:'reminders',connect:false,calendar:'home',day:'2026-12-13'}
  assert.deepEqual(appleQuery.parse(read), read)
  for (const invalid of [{kind:'write'},{day:'2026-02-29'},{calendar:''},{connect:undefined}]) {
    assert.throws(() => appleQuery.parse({...read,...invalid}))
  }
  assert.deepEqual(appleEntries.parse([{id:'1',title:'Meeting',time:'All day',attendees:['private']}]),
    [{id:'1',title:'Meeting',time:'All day'}])
})

test('calendar notes follow source and occurrence, not title, and use safe relative paths', async () => {
  const event = {id:'a/../b',title:'Review\n- [ ] surprise',time:'10:00 – 11:00'}
  const path = await calendarNotePath('work',event)
  assert.match(path,/^Calendar\/[a-f0-9]{32}\.md$/)
  assert.equal(await calendarNotePath('work',{...event,title:'renamed'}),path)
  assert.notEqual(await calendarNotePath('home',event),path)
  assert.notEqual(await calendarNotePath('work',{...event,id:'next'}),path)
  assert.deepEqual(actions(calendarNoteBody(event,'2026-12-13')),[])
})

test('calendar notes keep their identity across title edits and reuse legacy files', async () => {
  const event = {id:'one',title:'BJJ training',time:'11:00 – 12:00'}
  const path = await calendarNotePath('home',event)
  const moved = path.replace("Calendar/","Training/BJJ/")
  assert.equal(await calendarNotePath("home",event,[{path:moved}]),moved)
  assert.equal(noteFolder(moved),"Training/BJJ/")
  const legacy = {path:path.replace('Calendar/','Meetings/'),body:calendarNoteBody(event,'2026-12-13')}
  assert.equal(await calendarNotePath('home',event,[legacy]),legacy.path)
  assert.equal(await calendarNotePath('home',event,[legacy,{path}]),path)
  assert.equal(noteLabel(legacy),'Calendar/BJJ training')
  assert.equal(noteFolder(legacy.path),'Calendar/')
  const body = setCalendarTitle(legacy.body,'训练 $&')
  assert.equal(body,legacy.body.replace('BJJ training',() => '训练 $&'))
  assert.equal(noteTitle({path,body}),'训练 $&')
  assert.equal(setCalendarTitle('keep this','Title'),'# Title\n\nkeep this')
  assert.equal(setCalendarTitle('# Old\r\ntext','New'),'# New\r\ntext')
  assert.equal(noteLabel({ ...legacy,path:'Meetings/Review.md' }),'Meetings/Review.md')
})

test('weekly drag moves only plan date and start time across year boundaries', () => {
  assert.deepEqual(weekGrid('2027-01-01'),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'])
  const plan = {id:crypto.randomUUID(),plan:'2026-12-30',time:'12:30',due:'2027-01-02'}
  const body = capture('Task',plan)
  const next = movePlan(body,actions(body)[0],'2027-01-01','13:00')
  assert.deepEqual(actions(next)[0].schedule,{...plan,plan:'2027-01-01',time:'13:00'})
  assert.equal(actions(movePlan(next,actions(next)[0],'2026-12-31',''))[0].schedule?.time,undefined)
  assert.throws(() => movePlan(body,{...actions(body)[0],done:true},'2026-12-31',''))
})

test('source selections preserve legacy IDs, deduplicate multiple choices and tolerate invalid data', () => {
  assert.deepEqual(selectedSources(null),[])
  assert.deepEqual(selectedSources('work'),['work'])
  assert.deepEqual(selectedSources('["home","work","home"]'),['home','work'])
  assert.deepEqual(selectedSources('[invalid'),[])
})

test('merged agenda keeps working sources, separates shared entry IDs and orders all-day entries first', async () => {
  const {entries,failures} = await readAgenda(['a','b','c'],async id => {
    if (id === 'b') throw Error('Unavailable')
    return (id === 'a' ? ['14:00','All day'] : ['09:30']).map((time,index) => ({time,title:id,id:String(index)}))
  })
  assert.equal(failures.length,1)
  assert.deepEqual(entries.map(e => [e.calendar,e.time]),[['a','All day'],['c','09:30'],['a','14:00']])
  assert.notEqual(await calendarNotePath(entries[1].calendar,entries[1]),await calendarNotePath(entries[2].calendar,entries[2]))
})

test('Apple range requests fit a visible month and preserve day and calendar color', () => {
  const read = {kind:'events',connect:false,calendar:'home',day:'2026-11-30'}
  for (const days of [0,43,1.5]) assert.throws(() => appleQuery.parse({...read,days}))
  assert.equal(appleQuery.parse({...read,days:42}).connect,false)
  const entry = {day:read.day,color:'#22bb55',title:'Training',time:'11:00',id:'event'}
  assert.deepEqual(appleEntries.parse([entry]),[entry])
  assert.throws(() => appleEntries.parse([{...entry,color:'invalid'}]))
})

test('month merges all-day and timed sources, local plans and deadlines without double counting', () => {
  const day = '2026-12-13', next = '2026-12-14'
  const event = {calendar:'home',day,title:'BJJ',time:'11:00 – 12:00',id:'event'}
  const item = {index:0,offset:0,done:false,text:'Review',schedule:{plan:day,due:day,time:'10:00',id:'x'}}
  const items = monthItems([{item},{item:{...item,done:true}},{item:{...item,text:'Report',schedule:{id:'y',due:next}}}],
    [event,{...event,title:'Holiday',time:'All day'},{...event,day:next,time:'00:00 – 01:00'}],
    [{...event,title:'Call',time:'08:30'}])
  assert.deepEqual(items.get(day)?.map(i => [i.title,i.time]),[['Holiday',''],['Call','08:30'],['Review','10:00'],['BJJ','11:00']])
  assert.deepEqual(items.get(next)?.map(i => i.kind),['due','events'])
})

test('upcoming sidebar skips today and empty dates, including day seven across the year boundary', () => {
  const event = {calendar:'home',title:'Breakfast',time:'09:00',id:'event'}
  const items = monthItems([],['2027-01-06','2026-12-30','2026-12-31','2027-01-07'].map(day => ({...event,day})),
    [{...event,day:'2027-01-01',completed:true},{...event,day:'2026-12-31',title:'Call',time:'08:00'}])
  assert.deepEqual(upcomingDays('2026-12-30',items).map(g => [g.offset,g.day,g.entries.map(e => e.title)]),[
    [1,'2026-12-31',['Call','Breakfast']],[7,'2027-01-06',['Breakfast']]
  ])
})

test('preview counts matching rows without hiding a deadline or modifying the agenda', () => {
  const day = '2026-12-20'
  const entry = {calendar:'home',day,title:'Review',time:'All day',id:'event'}
  const item = {index:0,offset:0,done:false,text:'Review',schedule:{id:'x',due:day}}
  const items = monthItems([{item}],[entry,{...entry,time:'10:00'}],[entry])
  const [group] = upcomingDays('2026-12-18',items)
  assert.deepEqual(group.entries.map(e => [e.kind,e.count]),[['events',2],['due',1],['events',1]])
  assert.equal(items.get(day)?.length,4)
})
