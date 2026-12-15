import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { noteOutline } from '../src/renderer/note-outline.ts'

const state=(doc:string)=>EditorState.create({doc,extensions:[markdownLanguage]})

test('outline follows heading hierarchy and targets duplicate titles independently',()=>{
  const doc=state('# 训练\r\n### 动作\r\n###### 细节\r\n## 动作\r\n# 复盘')
  const entries=noteOutline(doc)
  assert.deepEqual(entries.map(s=>[s.label,s.depth]),[['训练',0],['动作',1],['细节',2],['动作',1],['复盘',0]])
  for (const item of entries) assert.equal(doc.sliceDoc(item.anchor,item.anchor+2),item.label)
  const edited=doc.update({changes:{from:0,to:entries[3].from,insert:'前言\n\n'}}).state
  assert.deepEqual(noteOutline(edited).map(s=>[s.label,s.depth,s.from]),[['动作',0,4],['复盘',0,10]])
})

test('outline shows heading text without formatting, empty headings or code examples',()=>{
  const doc=state(['# **训练** [链接](https://example.org) `动作` ###','## ','> # 引用','',
    '~~~md','# 示例','~~~','','第二节','---','','### <span style="color:red">要点</span>'].join('\n'))
  assert.deepEqual(noteOutline(doc).map(s=>s.label),['训练 链接 动作','第二节','要点'])
  assert.deepEqual(noteOutline(state('普通文本')),[])
})

test('outline includes headings beyond the initial parse window',()=>{
  const doc=state('正文\n\n'.repeat(10000)+'# 结尾')
  assert.equal(noteOutline(doc).at(-1)?.label,'结尾')
})
