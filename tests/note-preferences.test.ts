import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaults, favoriteNotes, relocate, type Preferences } from '../src/renderer/note-preferences.ts'
import { recentNotes } from '../src/shared/library.ts'

test('favorites keep starred order, skipping absent notes before limiting independently of recent',()=>{
  const notes=Array.from({length:12},(_,modified)=>({path:modified+'.md',modified,revision:'',body:''}))
  const prefs:Preferences={...defaults(),favorites:['gone.md','3.md','2.md','4.md','1.md'],favoriteLimit:3,recentLimit:10}
  assert.deepEqual(favoriteNotes(notes,prefs).map(n=>n.modified),[3,2,4])
  assert.deepEqual(recentNotes(notes,prefs.recentLimit).map(n=>n.modified),[11,10,9,8,7,6,5,4,3,2])
  assert.equal(favoriteNotes(notes,{...prefs,favoriteLimit:5}).length,4)
})

test('icons and favorites follow moves and nested folder renames and clear on trash',()=>{
  const prefs:Preferences={...defaults(),favorites:['A/sub/n.md','AA/n.md'],icons:{'A/sub/n.md':'🚀','AA/n.md':'⭐','A/a.md':'📍'}}
  const renamed=relocate(prefs,'A/','B/')
  assert.deepEqual(renamed.icons,{'B/sub/n.md':'🚀','AA/n.md':'⭐','B/a.md':'📍'})
  const moved=relocate(renamed,'B/sub/n.md','n.md')
  assert.deepEqual(moved.favorites,['n.md','AA/n.md'])
  assert.equal(moved.icons['n.md'],'🚀')
  assert.deepEqual(relocate(moved,'n.md'),{...defaults(),favorites:['AA/n.md'],icons:{'AA/n.md':'⭐','B/a.md':'📍'}})
})
