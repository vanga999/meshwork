import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { actions, toggleAction } from '../src/shared/library.ts'
import { capture, dayKey, inboxPath, monthGrid, onDate, outstanding, reschedule, reviewedBody } from '../src/shared/planner.ts'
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
