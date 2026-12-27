import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { noteDecorations } from '../src/renderer/note-format.ts'

function format(doc:string) {
  const state=EditorState.create({doc,extensions:markdown({base:markdownLanguage})})
  const viewport={from:0,to:doc.length}
  return noteDecorations({state,viewport,hasFocus:true},{tr:text=>text})
}

test('heading markers stay visible and editable until a separator is typed',()=>{
  for (const doc of ['#','##','##\n正文','#标签','##标题']) {
    const {all,atomic}=format(doc)
    assert.equal(all.size,0,doc)
    assert.equal(atomic.size,0,doc)
  }
  for (const doc of ['# ','## ','## 标题','###\t标题']) {
    const level=doc.search(/\s/)
    const {all,atomic}=format(doc)
    assert.equal(all.iter().value?.spec.class,'note-h'+level)
    assert.equal(atomic.iter().from,0)
    assert.equal(atomic.iter().to,level+1)
  }
})

test('document schedule controls follow nonempty task text and keep metadata hidden',()=>{
  const title='- [ ] 测试 **重连**'
  const planned='  - [x] second'
  const marker=' <!--mw:{"id":"27a5f6be-5128-4b50-b35d-64ae8b111a78","plan":"2026-12-27","time":"09:15","due":"2026-12-28","tags":["ops"]}-->'
  const doc=[title,planned+marker,'- [ ] ','','~~~','- [ ] example','~~~'].join('\n')
  function controls(enabled:boolean,readOnly=false) {
    const state=EditorState.create({doc,extensions:[markdown({base:markdownLanguage}),EditorState.readOnly.of(readOnly)]})
    const {all,atomic}=noteDecorations({state,viewport:{from:0,to:doc.length},hasFocus:true},
      {tr:text=>text,schedule:enabled ? ()=>{} : undefined})
    const buttons=[]
    for (let it=all.iter();it.value;it.next()) {
      if (it.value.spec.widget && it.from===it.to) buttons.push([it.from,it.value.spec.widget.summary])
    }
    const start=doc.indexOf('<!--mw:')
    assert.equal(atomic.iter(start).to,start+marker.length-1)
    return buttons
  }
  assert.deepEqual(controls(true),[[title.length,''],[doc.indexOf(marker),'2026-12-27 09:15 · Due 2026-12-28 · #ops']])
  assert.deepEqual(controls(false),[])
  assert.deepEqual(controls(true,true),[])
})
