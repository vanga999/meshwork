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
