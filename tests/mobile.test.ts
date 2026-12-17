import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { calendarNotePath } from '../src/shared/apple.ts'
import { actions } from '../src/shared/library.ts'

test('shared Swift / TypeScript task fixture',async () => {
  const raw=await readFile(new URL('../specs/fixtures/mobile.md',import.meta.url),'utf8')
  for (const body of [raw,raw.replaceAll('\n','\r\n')]) {
    const tasks=actions(body)
    assert.deepEqual(tasks.map(t=>[t.text,t.done]),[['设备验证',false],['完成',true]])
    assert.equal(tasks[0].schedule?.time,'09:30')
  }
})

test('portable occurrence key preserves legacy and moved notes',async () => {
  const entry={id:'abc/1',title:'周会',time:'09:30',source:'iCloud · 工作'}
  const expected='Calendar/de0e99d0a68ad22c1107be7f7c94851f.md'
  assert.equal(await calendarNotePath('phone',entry),expected)
  assert.equal(await calendarNotePath('mac',entry),expected)
  const old=await calendarNotePath('mac',{...entry,source:undefined})
  assert.equal(await calendarNotePath('mac',entry,[{path:old}]),old)
  const moved=expected.replace('Calendar','工作')
  assert.equal(await calendarNotePath('mac',entry,[{path:moved}]),moved)
  await assert.rejects(calendarNotePath('mac',entry,[{path:old},{path:moved}]))
})
