import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAppleWriter} from '../src/runtime/apple.ts'
import {appleEntries,appleWrite} from '../src/shared/apple.ts'
import {monthItems} from '../src/shared/month.ts'

const day = '2026-12-13'
const event = {kind:'events',operation:'create',requestId:crypto.randomUUID(),calendar:'sports',title:' BJJ ',day,endDay:day}
const target = {localId:'1',originalDay:day,revision:'123.456'}
const reminder = {kind:'reminders',operation:'complete',target,calendar:'personal',completed:true}

test('event writes require a complete interval and support all-day, overnight and repeat', () => {
  const write = appleWrite.parse({...event,repeat:'weekly',alert:15})
  assert.ok(write.operation === 'create' && write.title === 'BJJ')
  appleWrite.parse({...event,start:'23:00',endDay:'2026-12-14',end:'01:00'})
  for (const invalid of [{title:' '},{calendar:''},{endDay:'2026-12-12'},{start:'12:00'},
    {start:'12:00',end:'11:00'},{end:'24:00'},{alert:-2},{repeat:'sometimes'},{requestId:undefined}]) {
    assert.throws(() => appleWrite.parse({...event,...invalid}))
  }
})

test('Apple changes require a matching source type, local ID, revision and event occurrence', () => {
  appleWrite.parse(reminder)
  appleWrite.parse({...reminder,completed:false})
  const remove = {kind:'events',calendar:'sports',operation:'delete',target:{...target,occurrence:100}}
  appleWrite.parse(remove)
  for (const invalid of [{...remove,target},{...remove,target:undefined},{...remove,span:'future'},
    {...reminder,kind:'events'},{...reminder,target:{...target,revision:''}},{...reminder,target:remove.target},
    {...event,kind:'reminders'}]) assert.throws(() => appleWrite.parse(invalid))
})

test('Apple write queue deduplicates a submit, serializes changes and permits retry after failure', async () => {
  const sent:string[] = []
  let active = false
  const send = createAppleWriter(async raw => {
    assert.equal(active,false)
    active = true
    await Promise.resolve()
    const input = JSON.parse(raw)
    sent.push(input.operation)
    active = false
    if (sent.length === 1) throw Error('Read only')
  })
  await assert.rejects(send(event),/Read only/)
  await Promise.all([send(event),send(event),send(reminder)])
  assert.deepEqual(sent,['create','create','complete'])
})

test('completed reminders remain available for reopening but leave the month grid', () => {
  const [item] = appleEntries.parse([{id:'1',title:'Call',time:'11:00',day,completed:true,target}])
  assert.deepEqual(item.target,target)
  assert.equal(monthItems([],[],[{...item,calendar:'personal'}]).size,0)
  assert.equal(monthItems([],[],[{...item,calendar:'personal',completed:false}]).get(day)?.length,1)
})
