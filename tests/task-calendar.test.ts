import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,realpath,rm,unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { interval, recordTaskRemoval, syncTaskCalendar } from '../src/runtime/task-calendar.ts'
import { scanLibrary, writeNote } from '../src/runtime/library.ts'
import { capture, reschedule } from '../src/shared/planner.ts'
import { actions,toggleAction } from '../src/shared/library.ts'
import { personalProfileSchema } from '../src/shared/personal-profile.ts'

const day='2026-12-16'
const id=crypto.randomUUID()
const path='Inbox/task.md'
type FakeEvent={key:string;title:string;day:string;start?:string;endDay:string;end?:string;target:{localId:string;revision:string;occurrence:number;originalDay:string}}
async function setup(t:TestContext,body=capture('联调',{id,plan:day,time:'12:45',due:'2026-12-20'})) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'mw-events-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const config={root,calendar:'tests',minutes:30}
  const settings=new Map<string,string>()
  const store={getSetting:(k:string)=>settings.get(k),setSetting:(k:string,v:string)=>{settings.set(k,v)}}
  const events=new Map<string,FakeEvent>()
  const writes:string[]=[]
  const send=async(input:Record<string,unknown>)=>{
    assert.equal(input.calendar,'tests')
    if (input.taskLinks) return [...events.values()]
    const key=String(input.taskKey)
    writes.push(String(input.operation))
    if(input.operation==='delete') {events.delete(key);return []}
    if(input.operation==='create' && events.has(key)) return [events.get(key)]
    if(input.operation==='update') assert.deepEqual(input.target,events.get(key)?.target)
    const event={...input,key,target:{localId:key,revision:'1',originalDay:day,occurrence:123}} as FakeEvent
    events.set(key,event)
    return [event]
  }
  await writeNote(root,{root,path,body,revision:null,title:'会议',tags:['work']})
  const note=async()=> (await scanLibrary(root)).notes[0]
  async function change(fn:(body:string)=>string) {
    const current=await note()
    const saved=await writeNote(root,{root,...current,body:fn(current.body)})
    recordTaskRemoval(store,root,path,saved.body)
  }
  return {config,events,writes,change,note,store,send,run:()=>syncTaskCalendar(store,config,send),first:()=>[...events.values()][0]}
}

test('opt-in only, all-day and midnight rollover',()=>{
  assert.equal(personalProfileSchema.parse({nickname:'Me',avatar:null}).taskCalendar,undefined)
  assert.deepEqual(interval({title:'A',day},30),{title:'A',day,endDay:day})
  assert.deepEqual(interval({title:'A',day:'2026-12-31',start:'23:45'},30),{title:'A',day:'2026-12-31',start:'23:45',end:'00:15',endDay:'2027-01-01'})
})

test('timed task creates once, reschedules, completes, reopens and deletes its event',async t=>{
  const f=await setup(t)
  await f.run()
  await f.run()
  assert.equal(f.first().end,'13:15')
  await f.change(body=>reschedule(body,actions(body)[0],{id,plan:day,time:'15:30'}))
  await f.run()
  assert.equal(f.first().end,'16:00')
  for (const title of ['✅ 联调','联调']) {
    await f.change(body=>toggleAction(body,actions(body)[0]))
    await f.run()
    assert.equal(f.first().title,title)
  }
  await f.change(()=> '')
  await f.run()
  assert.deepEqual(f.writes,['create','update','update','update','delete'])
  assert.equal(f.events.size,0)
})

test('pull title and start changes while preserving the independent deadline, tags and unrelated text',async t=>{
  const f=await setup(t)
  await f.run()
  Object.assign(f.first(),{day:'2026-12-17',start:'10:45',title:'✅ 复盘'})
  assert.equal((await f.run()).changed,true)
  const note=await f.note()
  const [item]=actions(note.body)
  assert.equal(item.text,'复盘')
  assert.equal(item.done,true)
  assert.deepEqual(item.schedule,{id,plan:'2026-12-17',time:'10:45',due:'2026-12-20'})
  assert.deepEqual(note.tags,['work'])
  assert.equal(note.title,'会议')
  await f.run()
  assert.deepEqual(f.writes,['create'])
})

test('only open dated tasks are initially exported and clearing dates unlinks them',async t=>{
  const f=await setup(t,capture('due',{id,due:day})+capture('undated',{id:crypto.randomUUID()})+
    capture('done',{id:crypto.randomUUID(),plan:day}).replace('[ ]','[x]'))
  await f.run()
  assert.equal(f.events.size,1)
  assert.equal(f.first().start,undefined)
  await f.change(body=>reschedule(body,actions(body)[0],{id}))
  await f.run()
  assert.equal(f.events.size,0)
})

test('simultaneous edits, duplicate IDs and missing calendar entries never overwrite or recreate',async t=>{
  const f=await setup(t)
  await f.run()
  f.first().title='remote'
  await f.change(body=>body.replace('联调','local'))
  assert.match((await f.run()).errors[0].message,/both changed/)
  assert.match((await f.note()).body,/local/)
  f.events.clear()
  assert.match((await f.run()).errors[0].message,/missing/)
  await f.change(body=>body+body)
  assert.match((await f.run()).errors[0].message,/Duplicate/)
  assert.deepEqual(f.writes,['create'])
})

test('a missing file does not authorize deleting its event',async t=>{
  const f=await setup(t)
  await f.run()
  await unlink(join(f.config.root,path))
  await f.run()
  assert.equal(f.events.size,1)
  recordTaskRemoval(f.store,f.config.root,path)
  await f.run()
  assert.equal(f.events.size,0)
})

test('recover a lost create response using the same key after restart',async t=>{
  const f=await setup(t)
  const failed=await syncTaskCalendar(f.store,f.config,async input=>{await f.send(input);throw new Error('interrupted')})
  assert.match(failed.errors[0].message,/interrupted/)
  assert.deepEqual((await f.run()).errors,[])
  assert.equal(f.events.size,1)
})

test('switching calendars pauses earlier links, stopping a run prevents further writes',async t=>{
  const f=await setup(t)
  await f.run()
  await f.change(body=>body.replace('联调','更新'))
  const other=await syncTaskCalendar(f.store,{...f.config,calendar:'other'},f.send)
  assert.match(other.errors[0].message,/another calendar/)
  await syncTaskCalendar(f.store,f.config,f.send,()=>false)
  assert.deepEqual(f.writes,['create'])
  await f.run()
  assert.equal(f.first().title,'更新')
  assert.equal(f.events.size,1)
})

test('a committed event without revision metadata is not recreated on the next sync',async t=>{
  const f=await setup(t)
  const failed=await syncTaskCalendar(f.store,f.config,async input=>{
    await f.send(input)
    return [{key:input.taskKey,localId:input.taskKey}]
  })
  assert.match(failed.errors[0].message,/missing/)
  assert.deepEqual((await f.run()).errors,[])
  assert.deepEqual(f.writes,['create'])
})
