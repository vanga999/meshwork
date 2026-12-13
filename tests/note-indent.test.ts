import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { insertNewlineContinueMarkup, markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { indentUnit } from '@codemirror/language'
import { codeIndent, listIndent } from '../src/renderer/note-indent.ts'

function tab(doc:string,anchor:number,head=anchor,reverse=false) {
  let state=EditorState.create({doc,selection:{anchor,head},extensions:[markdown({base:markdownLanguage}),indentUnit.of('\t')]})
  const handled=[codeIndent,listIndent].some(command=>command(reverse)({state,dispatch:transaction=>{state=transaction.state}}))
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

test('Enter then Tab nests the new bullet and Enter continues at that depth',()=>{
  let state=EditorState.create({doc:'- abc',selection:{anchor:5},extensions:[markdown({base:markdownLanguage}),indentUnit.of('\t')]})
  const target={get state(){return state},dispatch:(tr:import('@codemirror/state').Transaction)=>{state=tr.state}}
  assert.ok(insertNewlineContinueMarkup(target))
  assert.ok(listIndent(false)(target))
  assert.equal(state.doc.toString(),'- abc\n  - ')
  assert.equal(state.selection.main.head,state.doc.length)
  state=state.update(state.replaceSelection('xyz')).state
  assert.ok(insertNewlineContinueMarkup(target))
  assert.equal(state.doc.toString(),'- abc\n  - xyz\n  - ')
  assert.ok(listIndent(true)(target))
  assert.equal(state.doc.toString(),'- abc\n  - xyz\n- ')
  assert.equal(state.selection.main.head,state.doc.length)
})

test('moving list items preserves descendants, selections and surrounding text',()=>{
  const doc='- a\n- b\n  - c\n- d\n- e'
  const nested='- a\n  - b\n    - c\n  - d\n- e'
  assert.equal(tab(doc,doc.indexOf('- e'),4),nested)
  assert.equal(tab(nested,4,nested.indexOf('- e'),true),doc)
  assert.equal(tab(doc,6),'- a\n  - b\n    - c\n- d\n- e')
  assert.equal(tab('* a\n* ',6),'* a\n  * ')
  assert.equal(tab('1. a\n2. b',9),'1. a\n   2. b')
  assert.equal(tab('- [ ] a\n- [ ] b',15),'- [ ] a\n  - [ ] b')
  assert.equal(tab('- a',3),undefined)
  assert.equal(tab('- a\n- b',7,7,true),undefined)
  assert.equal(tab('~~~\n- a\n- b\n~~~',10),'~~~\n- a\n- \tb\n~~~')
})

test('Tab restores a missing bullet separator before typing between existing items',()=>{
  const doc='- Work\n-\n- BJJ&MMA'
  let state=EditorState.create({doc,selection:{anchor:doc.indexOf('\n- BJJ')},extensions:[markdown({base:markdownLanguage})]})
  assert.ok(listIndent(false)({state,dispatch:tr=>{state=tr.state}}))
  state=state.update(state.replaceSelection('successful')).state
  assert.equal(state.doc.toString(),'- Work\n  - successful\n- BJJ&MMA')
  assert.equal(state.selection.main.head,state.doc.line(2).to)
})
