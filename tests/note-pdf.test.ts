import assert from 'node:assert/strict'
import test from 'node:test'
import { drawingPdfHtml, notePdfHtml } from '../src/runtime/note-pdf.ts'
import { boardLink } from '../src/shared/boards.ts'

test('PDF includes one title, styled text, tables, tasks and code without planner metadata', async()=>{
  const body=['# 周会','','Scott: <span style="color:#ff0000;font-weight:bold">kick off</span>.',
    '', '- [x] 完成 <!--mw:{"id":"private"}-->', '', '| A | B |','|---|---|','| a | b |',
    '', '```html','<span>example</span>','```'].join('\n')
  const html=await notePdfHtml('周会',body,async()=>'')
  assert.equal(html.match(/<h1>/g)?.length,1)
  assert.match(html,/<span style="color:#ff0000;font-weight:bold">kick off<\/span>/)
  assert.match(html,/<table>/)
  assert.match(html,/checked/)
  assert.match(html,/&lt;span&gt;example/)
  assert.doesNotMatch(html,/private/)
})

test('PDF restricts images to embedded board previews and escapes raw markup',async()=>{
  const href='assets/12345678-abcd-abcd-abcd-123456789abc.excalidraw'
  const images:string[]=[]
  const body='![remote](https://example.org/x.png)\n\n<script>alert(1)</script>\n\n[bad](javascript:alert)'+boardLink(href).repeat(2)
  const html=await notePdfHtml('A < B',body,async path=>{images.push(path);return 'YWJj'})
  assert.deepEqual(images,[href])
  assert.match(html,/<h1>A &lt; B<\/h1>/)
  assert.equal(html.match(/data:image\/png;base64,YWJj/g)?.length,2)
  assert.doesNotMatch(html,/<script>|javascript:|example\.org/)
})

test('PDF keeps the note title above a different first section',async()=>{
  const html=await notePdfHtml('BJJ动作整理','# 站立摔法',async()=>'')
  assert.match(html,/<h1>BJJ动作整理<\/h1>\s*<h1>站立摔法<\/h1>/)
})

test('drawing PDF embeds only a PNG and escapes its title',()=>{
  const html=drawingPdfHtml('<diagram>','iVBORw0KGgoAAA==')
  assert.ok(html.includes('<h1>&lt;diagram&gt;</h1>'))
  assert.ok(html.includes('src="data:image/png;base64,iVBORw0KGgoAAA=="'))
  assert.throws(()=>drawingPdfHtml('x','iVBORw0KGgo"><script>'),/Invalid/)
})
