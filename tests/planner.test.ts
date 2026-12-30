import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { recentNotes, actions, toggleAction, noteTitle, noteLabel, sidebarFolders } from '../src/shared/library.ts'
import { movePlan, calendarRange, pageDayStrip, shiftDay, dayStripStart, deleteItemBody, inboxFilters, matchesInbox, inboxCounts, capture, dayKey, inboxPath, monthGrid, onDate, outstanding, reschedule, reviewedBody } from '../src/shared/planner.ts'
import { taskInputSchema } from '../src/shared/workflow.ts'

test('captured items round-trip without leaking planning metadata into task text', () => {
  const id = randomUUID()
  const schedule = {id,plan:'2026-12-12',time:'09:30',due:'2026-12-13'}
  const body = capture(' 联调  #meeting ',schedule)
  const [item] = actions(body)
  assert.equal(item.text, '联调  #meeting')
  assert.deepEqual(item.schedule, schedule)
  assert.equal(onDate(item, '2026-12-12'), true)
  assert.equal(onDate(item, '2026-12-13'), true)
  assert.equal(onDate(item, '2026-12-14'), false)
  assert.ok(outstanding(item, '2026-12-14'))
  const done = actions(toggleAction(body,item))[0]
  assert.equal(done.done,true)
  assert.equal(outstanding(done,'2026-12-14'),false)
  assert.deepEqual(done.schedule,schedule)
  assert.throws(() => capture('one\n- [ ] two',{id}))
})

test('rescheduling preserves nested Markdown, CRLF and unrelated items', () => {
  const body = '# Plans\r\n  * [ ] check **this**  \r\n  * [ ] another\r\n'
  const id = randomUUID()
  const next = reschedule(body,actions(body)[0],{id,plan:'2028-02-29'})
  const returned = reschedule(next,actions(next)[0],{id})
  assert.equal(returned.replace(/ <!--mw:.*?-->/,''),body)
  assert.deepEqual(actions(returned)[0].schedule,{id})
  assert.equal(actions(returned)[1].schedule,undefined)
  assert.throws(() => reschedule(body,actions(body)[0],{id,plan:'2026-02-29'}))
  assert.throws(() => capture('a',{id,time:'09:30'}))
  assert.throws(() => capture('a',{id,plan:'2026-10-01',time:'25:00'}))
})

test('calendar uses local days and Monday weeks across leap years and year boundaries', () => {
  assert.equal(dayKey(new Date(2026,11,31,23,55)), '2026-12-31')
  assert.equal(monthGrid('2027-01-01')[0],'2026-12-28')
  assert.ok(monthGrid('2028-02-12').includes('2028-02-29'))
  assert.equal(new Set(monthGrid('2026-03-01')).size,42)
  assert.equal(monthGrid('2026-12-13').length,35)
  assert.equal(monthGrid('2026-12-13').at(-1),'2027-01-03')
  assert.equal(monthGrid('2021-02-01').length,28)
})

test('summary is quoted, only the original action is completed and example actions stay inert', () => {
  const body = capture('check',{id:randomUUID()})+'- [ ] keep\n'
  const next = reviewedBody(body,actions(body)[0],'summary\n- [ ] example\n~~~')
  assert.deepEqual(actions(next).map(item => [item.done,item.text]),[[true,'check'],[false,'keep']])
  assert.ok(next.includes('> summary\n> - [ ] example'))
})

test('legacy checkboxes and malformed annotations remain intact, invalid task sources are rejected', () => {
  const body = '- [ ] one <!--mw:{"id":"unknown"}-->\n- [ ]  \n'
  assert.equal(actions(body).length,1)
  assert.equal(actions(body)[0].text,'one <!--mw:{"id":"unknown"}-->')
  const input = {projectId:randomUUID(),objective:'run'}
  assert.deepEqual(taskInputSchema.parse(input),input)
  assert.throws(() => taskInputSchema.parse({...input,item:{id:'bad'}}))
})

test('inbox filenames cannot create directories from note content', () => {
  const id = randomUUID()
  assert.equal(inboxPath('2026-12-12',id,'../联调: 复核/..'), 'Inbox/2026-12-12 联调 复核 '+id.slice(0,8)+'.md')
})

test('Inbox defaults to scheduled actions and treats a deadline alone as scheduled', () => {
  assert.deepEqual(inboxFilters, ['Scheduled','Unscheduled','All','Completed'])
  const id = randomUUID()
  const day = '2026-12-14'
  const items = actions([
    capture('Today',{id,plan:day}),
    capture('Deadline',{id:randomUUID(),due:day}),
    capture('Inbox',{id:randomUUID()}),
    '- [ ] Note',
    capture('Finished',{id:randomUUID(),plan:day}).replace('[ ]','[x]'),
    '- [x] Done'
  ].join('\n'))
  assert.deepEqual(inboxFilters.map(filter=>items.filter(item=>matchesInbox(item,filter)).map(item=>item.text)), [
    ['Today','Deadline'], ['Inbox','Note'], ['Today','Deadline','Inbox','Note'], ['Finished','Done']
  ])
})

test('reopening a completed item restores its original inbox filters', () => {
  for (const plan of ['2026-12-14', undefined]) {
    const body = capture('Review',{id:randomUUID(),plan})
    const completed = toggleAction(body,actions(body)[0])
    const [done] = actions(completed)
    assert.deepEqual(inboxFilters.filter(filter=>matchesInbox(done,filter)), ['Completed'])
    const [reopened] = actions(toggleAction(completed,done))
    assert.deepEqual(inboxFilters.filter(filter=>matchesInbox(reopened,filter)), [plan ? 'Scheduled' : 'Unscheduled','All'])
  }
})

test('Inbox badges separate completed and open search results, including deadline-only items', () => {
  const due = '2026-12-14'
  const rows = actions([capture('Review',{id:randomUUID(),due}), '- [ ] Review notes', '- [x] Review done', '- [ ] Other'].join('\n')).map(item=>({item}))
  assert.deepEqual(inboxCounts(rows), {Scheduled:1, Unscheduled:2, All:3, Completed:1})
  assert.deepEqual(inboxCounts(rows.filter(({item})=>item.text.includes('Review'))), {Scheduled:1, Unscheduled:1, All:2, Completed:1})
  assert.deepEqual(inboxCounts(rows.filter(({item})=>item.done)), {Scheduled:0, Unscheduled:0, All:0, Completed:1})
})

test('deleting a capture uses Trash only when the generated note has no other content', () => {
  const id=randomUUID(), day='2026-12-14'
  const path=inboxPath(day,id,'Review')
  const body=capture('Review',{id,plan:day})
  const [item]=actions(body)
  assert.equal(deleteItemBody(path,body,item),null)
  const done=toggleAction(body,item)
  assert.equal(actions(done)[0].done,true)
  assert.equal(deleteItemBody(path,done,actions(done)[0]),null)
  assert.equal(deleteItemBody(path,done+'Keep this summary',actions(done)[0]),'Keep this summary')
  assert.equal(deleteItemBody('Notes/Review.md',body,item),'')
  assert.throws(()=>deleteItemBody(path,body.replace('Review','Changed'),item),/changed/)
})

test('deletion removes only the chosen line, preserving duplicate items, nested notes and CRLF', () => {
  const body='# Plan\r\n- [ ] Check\r\n- [x] Check\r\n  - [ ] Keep\r\n'
  const remaining=deleteItemBody('Plan.md',body,actions(body)[1])
  assert.equal(remaining,'# Plan\r\n- [ ] Check\r\n  - [ ] Keep\r\n')
})

test('Inbox identifiers and the sidebar shortcut are visible only in debug mode', () => {
  const id=randomUUID()
  const path=inboxPath('2026-12-13',id,'对齐项目进度')
  const note={path,body:capture('对齐项目进度',{id})}
  assert.equal(noteTitle(note),'2026-12-13 对齐项目进度')
  assert.equal(noteLabel(note),'Inbox/2026-12-13 对齐项目进度.md')
  assert.equal(noteTitle(note,true),'2026-12-13 对齐项目进度 '+id.slice(0,8))
  assert.equal(noteLabel(note,true),path)
  assert.equal(noteLabel({...note,body:'# My own note'}),path)
  assert.equal(noteLabel({...note,path:'Projects/'+path}),'Projects/'+path)
  const folders=['Inbox/','training/','training/Inbox/']
  assert.deepEqual(sidebarFolders(folders),folders.slice(1))
  assert.deepEqual(sidebarFolders(folders,true),folders)
})

test('Today pages by a full row and preserves the selected column', () => {
  for (const count of [7,9,12]) {
    for (const offset of [0,3,count-1]) {
      const strip = {start:0,offset,count}
      const next = pageDayStrip(strip,1)
      assert.deepEqual(next,{start:count,offset:offset+count,count})
      assert.deepEqual(pageDayStrip(next,-1),strip)
      assert.deepEqual(pageDayStrip(strip,-1),{start:-count,offset:offset-count,count})
    }
  }
  const next = pageDayStrip({start:0,offset:0,count:12},1)
  assert.equal(shiftDay('2026-12-16',next.start),'2026-12-28')
  assert.equal(shiftDay('2026-12-16',next.start+next.count-1),'2027-01-08')
})

test('Today keeps dates in place until selection leaves the visible strip', () => {
  for (const count of [7,9,12]) {
    for (const selected of [1,2,count-1,0]) assert.equal(dayStripStart(0,selected,count),0)
    assert.equal(dayStripStart(0,-1,count),-1)
    assert.equal(dayStripStart(0,count,count),1)
    assert.equal(dayStripStart(1,2,count),1)
  }
  assert.equal(dayStripStart(0,11,7),5)
  assert.equal(dayStripStart(5,11,12),5)
})

test('Recent notes ranks the latest five edits and skips only untouched legacy task captures',()=>{
  const notes=[1,4,3,5,2,6].map(modified=>({path:modified+'.md',modified,revision:'r',body:''}))
  const id=randomUUID()
  const legacy={path:inboxPath('2026-12-16',id,'Review'),body:capture('Review',{id}),modified:10,revision:'r'}
  const linked={...legacy,title:'Review',modified:8}
  const edited={...legacy,body:legacy.body+'Meeting notes',modified:9}
  assert.deepEqual(recentNotes([...notes,legacy]).map(n=>n.modified),[6,5,4,3,2])
  assert.equal(recentNotes([...notes,linked])[0],linked)
  assert.equal(recentNotes([...notes,edited])[0],edited)
  notes[0].modified=12
  assert.deepEqual(recentNotes(notes).map(n=>n.modified),[12,6,5,4,3])
  assert.deepEqual(notes.map(n=>n.modified),[12,4,3,5,2,6])
})

test('calendar drag includes both endpoints in either direction and leaves clicks alone', () => {
  const range = {day:'2026-12-26',endDay:'2027-01-03'}
  assert.deepEqual(calendarRange(range.day,range.endDay),range)
  assert.deepEqual(calendarRange(range.endDay,range.day),range)
  assert.equal(calendarRange(range.day,range.day),undefined)
})

test('task tags stay on their own action through scheduling, completion and removal', () => {
  const id = randomUUID()
  const body = '- [ ] 现场检查\n- [ ] Next\n'
  const tagged = reschedule(body,actions(body)[0],{id,tags:['EAP','现场--验证','EAP']})
  const [item,other] = actions(tagged)
  assert.equal(item.text,'现场检查')
  assert.equal(matchesInbox(item,'Unscheduled'),true)
  assert.equal(other.schedule,undefined)
  assert.ok(!tagged.includes('现场--验证'))
  assert.deepEqual(item.schedule?.tags,['EAP','现场--验证'])
  const planned = reschedule(tagged,item,{...item.schedule!,plan:'2026-12-22'})
  const moved = movePlan(planned,actions(planned)[0],'2026-12-23','09:00')
  const done = toggleAction(moved,actions(moved)[0])
  assert.deepEqual(actions(done)[0].schedule?.tags,item.schedule?.tags)
  const untagged = reschedule(done,actions(done)[0],{id,plan:'2026-12-23',time:'09:00'})
  assert.equal(actions(untagged)[0].schedule?.tags,undefined)
})
