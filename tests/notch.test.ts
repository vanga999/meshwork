import test from 'node:test'
import assert from 'node:assert/strict'
import { hoverState, nextEvent, notchBounds, todayActions } from '../src/shared/notch.ts'
import { capture } from '../src/shared/planner.ts'
import { toggleAction } from '../src/shared/library.ts'

test('notch centers on offset displays and ignores short pointer crossings',()=>{
  assert.deepEqual(notchBounds({x:-1500,y:240,width:1500}),{x:-966,y:240,width:432,height:292})
  assert.equal(hoverState(false,true,159),false)
  assert.equal(hoverState(false,true,160),true)
  assert.equal(hoverState(true,false,419),true)
  assert.equal(hoverState(true,false,420),false)
  assert.equal(hoverState(true,true,900),true)
})

test('notch selects open Today items and keeps original checkbox offsets',()=>{
  const day='2026-12-16'
  const body=['2026-12-17','2026-12-15',day,day].map((plan,i)=>
    capture('task '+i,{id:crypto.randomUUID(),plan,time:i===2?'09:00':'10:00'})).join('')
  const note={body,path:'test.md',revision:'a'.repeat(64),modified:0}
  const rows=todayActions([note],day)
  assert.deepEqual(rows.map(r=>r.item.text),['task 2','task 1'])
  note.body=toggleAction(body,rows[0].item)
  assert.deepEqual(todayActions([note],day).map(r=>r.item.text),['task 1','task 3'])
})

test('next meeting takes priority over all-day events, excluding past meetings',()=>{
  const entries=['All day','09:00 – 09:30','11:00 – 12:00'].map(time=>({time,id:time,title:time}))
  assert.equal(nextEvent(entries,'2026-12-16','10:00'),entries[2])
  assert.equal(nextEvent(entries,'2026-12-16','13:00'),entries[0])
})
