import assert from 'node:assert/strict'
import test from 'node:test'
import { colorCode, fenceLanguage, languageId } from '../src/renderer/note-code.ts'

test('automatic highlighting recognizes a short Go struct without a language tag',()=>{
  const code='type struct {\n\n}'
  const {detected,tokens}=colorCode(code,'')
  assert.equal(detected,'go')
  assert.deepEqual(tokens.filter(t=>t.kind==='hljs-keyword').map(t=>code.slice(t.from,t.to)),['type','struct'])
})

test('explicit languages produce source offsets, with plain text and unknown tags left intact',()=>{
  const code='const value = "中文🙂" // hello'
  assert.equal(languageId('JS'),'javascript')
  const {tokens}=colorCode(code,'js')
  assert.deepEqual(tokens.map(t=>code.slice(t.from,t.to)),['const','"中文🙂"','// hello'])
  for (const tag of ['plaintext','unknown-lang']) assert.deepEqual(colorCode(code,tag).tokens,[])
})

test('changing languages preserves both fence styles and trailing attributes',()=>{
  for (const [input,expected] of [['```','```go'],['~~~~ js title="a"','~~~~ go title="a"'],['````python','````go']]) {
    const info=fenceLanguage(input)!
    assert.equal(input.slice(0,info.from)+'go'+input.slice(info.to),expected)
  }
})
