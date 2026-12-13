import test from 'node:test'
import assert from 'node:assert/strict'
import { translate } from '../src/renderer/language.ts'
import { commands, formatBlock } from '../src/renderer/note-commands.ts'

test('English command labels and hints have Chinese translations',()=>{
  const labels=[...commands.map(command=>command[1]),'Language','Basics','Common','Type to search',
    'Auto-detect','Plain text','Code language','Type / to insert a block']
  for (const text of labels) {
    assert.doesNotMatch(text,/\p{Script=Han}/u)
    assert.equal(translate('en',text),text)
    assert.match(translate('zh-CN',text),/\p{Script=Han}/u)
  }
  assert.equal(translate('zh-CN','Unknown label'),'Unknown label')
})

test('translated templates select exactly the editable text and keep the rest of the line',()=>{
  for (const language of ['en','zh-CN'] as const) {
    for (const id of ['link','table']) {
      const command=commands.find(c=>c[0]===id)!
      const {insert,cursor,select}=formatBlock('/ existing',0,1,command,key=>translate(language,key))
      assert.equal(insert.slice(cursor,cursor+select!),id==='link'?'https://':translate(language,'Column 1'))
      assert.ok(insert.endsWith(' existing'))
    }
  }
})
