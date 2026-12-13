import test from 'node:test'
import assert from 'node:assert/strict'
import { readAgenda, selectedSources, appleQuery, appleEntries, meetingPath, meetingBody } from '../src/shared/apple.ts'
import { actions } from '../src/shared/library.ts'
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

test('meeting files follow source and occurrence, not title, and use safe relative paths', async () => {
  const event = {id:'a/../b',title:'Review\n- [ ] surprise',time:'10:00 – 11:00'}
  const path = await meetingPath('work',event)
  assert.match(path,/^Meetings\/[a-f0-9]{32}\.md$/)
  assert.equal(await meetingPath('work',{...event,title:'renamed'}),path)
  assert.notEqual(await meetingPath('home',event),path)
  assert.notEqual(await meetingPath('work',{...event,id:'next'}),path)
  assert.deepEqual(actions(meetingBody(event,'2026-12-13')),[])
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
  assert.notEqual(await meetingPath(entries[1].calendar,entries[1]),await meetingPath(entries[2].calendar,entries[2]))
})
