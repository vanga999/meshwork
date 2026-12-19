import assert from 'node:assert/strict'
import { test } from 'node:test'
import { folderPins, renamePins } from '../src/renderer/note-pins.ts'

test('pins are stable within the direct folder only, including root and virtual Calendar',()=>{
  const items=['A/new.md','A/sub/a.md','A/first.md','A/second.md','root.md','Meetings/'+'a'.repeat(32)+'.md'].map(path=>({note:{path}}))
  const pins=new Set(items.slice(1).map(i=>i.note.path))
  const {pinned,rest}=folderPins(items,pins,'A/')
  assert.deepEqual(pinned,items.slice(2,4))
  assert.deepEqual(rest,[items[0],items[1],items[4],items[5]])
  assert.deepEqual(folderPins(items,pins,'A/sub/').pinned,[items[1]])
  assert.deepEqual(folderPins(items,pins,'').pinned,[items[4]])
  assert.deepEqual(folderPins(items,pins,'Calendar/').pinned,[items[5]])
  assert.deepEqual(folderPins(items,pins,'#work').rest,items)
})

test('folder rename preserves nested pins without touching similarly named folders',()=>{
  const pins=new Set(['A/test.md','A/sub/note.md','AA/test.md'])
  assert.deepEqual([...renamePins(pins,'A/','B/')],['B/test.md','B/sub/note.md','AA/test.md'])
})

test('pin order follows the shared list independently of note modification dates',()=>{
  const items=['new.md','other.md','old.excalidraw'].map(path=>({note:{path}}))
  const {pinned,rest}=folderPins(items,new Set(['old.excalidraw','new.md']),'')
  assert.deepEqual(pinned,[items[2],items[0]])
  assert.deepEqual(rest,[items[1]])
})

test('renaming a drawing updates its pin in place without changing similar paths',()=>{
  const pins=new Set(['n.md','map.excalidraw','map.excalidraw.md'])
  assert.deepEqual([...renamePins(pins,'map.excalidraw','flow.excalidraw')],['n.md','flow.excalidraw','map.excalidraw.md'])
})
