import test from 'node:test'
import assert from 'node:assert/strict'
import { noteSpan, styledText } from '../src/renderer/note-paste.ts'
import { noteSummary, noteText, previewText } from '../src/renderer/note-summary.ts'

test('formatted runs preserve bilingual paragraphs and adjacent emphasis',()=>{
  const style='color:#ef4030;font-weight:bold'
  const result=styledText('Scott: kick off.\r\n\r\n我们开始吧',[
    {text:'Scott: ',style:''},{text:'kick off',style},{text:'.',style:''},
    {text:'我们',style:''},{text:'开始',style},{text:'吧',style:''}
  ])
  assert.equal(result,`Scott: <span style="${style}">kick off</span>.\n\n我们<span style="${style}">开始</span>吧`)
})

test('a styled run never spans editor lines',()=>{
  const style='background-color:#fff8d2'
  assert.equal(styledText('a\n\nb',[{text:'a b',style}]),`<span style="${style}">a</span>\n\n<span style="${style}">b</span>`)
})

test('leave plain or inconsistent clipboard data to CodeMirror',()=>{
  assert.equal(styledText('hello',[{text:'hello',style:''}]),undefined)
  assert.equal(styledText('hello world',[{text:'hello',style:'font-weight:bold'}]),undefined)
  assert.equal(styledText('hello',[{text:'other',style:'font-weight:bold'}]),undefined)
})

test('accept only canonical formatting on a note span',()=>{
  const style='color:#ffffff80;background-color:#112233;font-style:italic;text-decoration:underline line-through'
  assert.equal(noteSpan(`<span style="${style}">`),style)
  for (const bad of ['position:fixed','color:#ffffff;background:url(x)','color:red','font-weight:bold" onclick="x']) {
    assert.equal(noteSpan(`<span style="${bad}">`),undefined)
  }
})

test('note previews count visible characters and preserve literal text across styled runs',()=>{
  const style='color:#191919;background-color:#ffffff;font-weight:bold;font-style:italic;text-decoration:underline'
  const text="Scott: Let's kick off. 我们开始吧。 2 < 3 & 5 > 4"
  const body=styledText(text,[
    {text:'Scott:',style:''},{text:"Let's",style},{text:'kick off.',style:'color:#ef4030'},
    {text:'我们开始吧。 2 < 3 & 5 > 4',style:''}
  ])!
  assert.equal(previewText(body),text)
  assert.equal(noteSummary('# Title\n'+body+'x'.repeat(100)),text.padEnd(100,'x'))
})

test('shared text keeps the title without rich paste markup, internal schedules or drawing paths',()=>{
  const id='12345678-abcd-abcd-abcd-123456789abc'
  const path='assets/'+id+'.excalidraw'
  const body='# Title\n- [ ] <span style="color:#191919">工作</span> <!--mw:{"id":"test"}-->\n[![Drawing]('+path+'.png)]('+path+')'
  assert.equal(noteText(body),'# Title\n- [ ] 工作\n[Drawing]')
})
