import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { indentUnit } from '@codemirror/language'
import { codeIndent } from '../src/renderer/note-indent.ts'

function tab(doc:string,anchor:number,head=anchor,reverse=false) {
  let state=EditorState.create({doc,selection:{anchor,head},extensions:[markdown(),indentUnit.of('\t')]})
  const handled=codeIndent(reverse)({state,dispatch:transaction=>{state=transaction.state}})
  return handled ? state.doc.toString() : undefined
}

test('Tab indents an empty code line or inserts a tab at the cursor',()=>{
  assert.equal(tab('```\n\n```',4),'```\n\t\n```')
  assert.equal(tab('```go\nab\n```',7),'```go\na\tb\n```')
})
test('Tab and Shift+Tab indent selected code lines without changing fences',()=>{
  const doc='~~~\na\nb\n~~~'
  const indented='~~~\n\ta\n\tb\n~~~'
  assert.equal(tab(doc,4,8),indented)
  assert.equal(tab(indented,10,4,true),doc)
  assert.equal(tab(doc,4,9),undefined)
  assert.equal(tab(doc,8),undefined)
  assert.equal(tab('hello',2),undefined)
})
