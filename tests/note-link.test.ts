import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { linkAt, linkMarkdown } from '../src/renderer/note-link.ts'

const state=(doc:string)=>EditorState.create({doc,extensions:[markdownLanguage]})

test('note link ranges preserve surrounding text and round-trip punctuation',()=>{
  const href='https://example.org/a_(b)?x=1&y=2'
  const label='动作[1]'
  const text=linkMarkdown(label,href)!
  const doc=state('前文 '+text+' 后文')
  const expected={from:3,to:3+text.length,href,label}
  assert.deepEqual(linkAt(doc,3),expected)
  assert.deepEqual(linkAt(doc,5),expected)
  assert.equal(doc.update({changes:{...expected,insert:label}}).state.doc.toString(),'前文 动作[1] 后文')
})

test('links follow the destination even when the label contains a different URL',()=>{
  const href='https://example.org/?x=1'
  assert.equal(linkAt(state(linkMarkdown('',href)!),0)?.href,href)
  assert.equal(linkAt(state('[https://other.org](https://example.org/?x=1 "title")'),0)?.href,href)
  assert.equal(linkAt(state('<https://example.org/?x=1>'),0)?.href,href)
  assert.equal(linkAt(state('[视频](<https://example.org/?x=1>)'),0)?.href,href)
})

test('invalid destinations, code, images and local resources cannot launch the browser',()=>{
  for (const url of ['javascript:alert(1)','file:///path','https://name:pass@example.org','https://','data:text/html,x','../note.md']) {
    assert.equal(linkMarkdown('标题',url),undefined)
    assert.equal(linkAt(state('[https://example.org]('+url+')'),0),undefined)
  }
  assert.equal(linkAt(state('![image](https://example.org)'),0),undefined)
  assert.equal(linkAt(state('`[link](https://example.org)`'),2),undefined)
})
