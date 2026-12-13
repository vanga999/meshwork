import test from 'node:test'
import assert from 'node:assert/strict'
import { commands, formatBlock, slashQuery, type NoteCommand } from '../src/renderer/note-commands.ts'
import { actions } from '../src/shared/library.ts'

function apply(before:string, id:NoteCommand[0], after='') {
  const match=slashQuery(before)
  const command=match?.options.find(option=>option[0]===id)
  assert.ok(match && command)
  return formatBlock(before+after,match.start,before.length,command)
}

test('slash commands match Chinese, full-width slash and English shortcuts',()=>{
  assert.deepEqual(slashQuery('/')?.options,commands)
  assert.deepEqual(slashQuery('／标题')?.options.map(c=>c[0]),['h1','h2','h3','h4'])
  assert.equal(slashQuery('/H2')?.options[0][0],'h2')
  assert.equal(slashQuery('/todo')?.options[0][0],'task')
  for (const text of ['https://','a/b','/unknown','12/13','/h2 ']) assert.equal(slashQuery(text),undefined)
})

test('block conversion changes only the prefix and command',()=>{
  assert.deepEqual(apply('### /h2','h2','计划'),{insert:'## 计划',cursor:3})
  assert.deepEqual(apply('1. /文本','text','内容'),{insert:'内容',cursor:0})
  assert.deepEqual(apply('原文 /引用','quote','后续'),{insert:'> 原文 后续',cursor:5})
  assert.equal(apply('/有序','ordered').insert,'1. ')
  assert.equal(apply('/无序','bullet').insert,'- ')
  assert.equal(apply('/分隔','divider','后续').insert,'***\n后续')
})

test('tasks are recognized by the planner and code blocks protect example tasks',()=>{
  const task=apply('/任务','task','复核')
  assert.equal(actions(task.insert)[0].text,'复核')
  assert.equal(task.cursor,6)
  const code=apply('/code','code',task.insert)
  assert.equal(code.insert.slice(4,code.cursor),task.insert)
  assert.deepEqual(actions(code.insert),[])
})

test('link and table commands select the first editable placeholder',()=>{
  for (const id of ['link','table'] as const) {
    const {insert,cursor,select}=apply('记录 /'+id,id,'后续')
    assert.equal(insert.slice(cursor,cursor+select!),id==='link'?'https://':'Column 1')
    assert.ok(insert.startsWith('记录 ') && insert.endsWith('后续'))
  }
})

test('drawing command matches Chinese and English search terms at the insertion point',()=>{
  for (const keyword of ['画图','画板','绘图','draw','board','excalidraw']) {
    const match=slashQuery('正文 /'+keyword)
    assert.equal(match?.options[0][0],'drawing')
    assert.equal(match?.start,3)
  }
})
