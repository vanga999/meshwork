import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, symlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { changeLibrary, readNoteImage, saveNoteImage, writeNote } from '../src/runtime/library.ts'
import { maxImageBytes, imageAsset, imageHref, relocateImages } from '../src/shared/note-image.ts'
import { notePdfHtml } from '../src/runtime/note-pdf.ts'
import { noteSummary } from '../src/renderer/note-summary.ts'
import { pasteNote, prepareImage, saveImages } from '../src/renderer/note-paste.ts'
import { EditorState } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import type { EditorView } from '@codemirror/view'

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const bytes=Uint8Array.from(Buffer.from(png,'base64')).buffer

test('clipboard images take precedence over HTML outside code and read-only editors',()=>{
  const file=new File([bytes],'shot.png',{type:'image/png'})
  const event={clipboardData:{files:[file],types:['Files','text/html']}} as unknown as ClipboardEvent
  const received:File[]=[]
  function paste(doc:string,readonly=false) {
    const state=EditorState.create({doc,selection:{anchor:1},extensions:[markdown(),EditorState.readOnly.of(readonly)]})
    return pasteNote(event,{state} as EditorView,files=>received.push(...files))
  }
  assert.equal(paste('ab'),true)
  assert.equal(paste('ab',true),false)
  assert.equal(paste('`code`'),false)
  assert.deepEqual(received,[file])
})

test('pasted images survive moves, copies and PDF rendering without exposing paths in summaries',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'note-image-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const path=await saveNoteImage(root,{root,bytes})
  const body='![Image]('+imageHref('A.md',path)+')'
  const note=await writeNote(root,{root,path:'A.md',body,revision:null})
  const [moved]=(await changeLibrary(root,{kind:'move',root,path:note.path,revision:note.revision,folder:'One/Two'})).notes
  assert.equal(moved.body,'![Image](../../'+path+')')
  assert.equal(noteSummary(moved.body),'[Image]')
  assert.equal(relocateImages(moved.body,moved.path,'copy.md'),body)
  const html=await notePdfHtml('A',moved.body,href=>readNoteImage(root,{root,path:imageAsset(moved.path,href)}))
  assert.ok(html.includes('data:image/png;base64,'+png))
  assert.equal(imageAsset(moved.path,'../../../'+path),undefined)
  await assert.rejects(readNoteImage(root,{root,path:'../'+path}))
  await assert.rejects(saveNoteImage(root,{root,bytes:new ArrayBuffer(0)}))
  await assert.rejects(saveNoteImage(root,{root:root+'/other',bytes}))
})

test('image writes reject a redirected assets folder',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'note-image-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'other'))
  await symlink(join(root,'other'),join(root,'assets'))
  await assert.rejects(saveNoteImage(root,{root,bytes}))
})

test('Quick Notes embed prepared images in order with library-relative links',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'quick-images-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const path='Quick Notes/example.md'
  const images=[1,2].map(()=>({png:new Blob([bytes],{type:'image/png'})}))
  const assets:string[]=[]
  const body=await saveImages(images,root,path,async input=>{
    const asset=await saveNoteImage(root,input)
    assets.push(asset)
    return asset
  })
  assert.equal(assets.length,2)
  assert.equal(body,assets.map(asset=>'![Image](../'+asset+')\n').join(''))
  const note=await writeNote(root,{root,path,revision:null,body,title:'Image note'})
  assert.equal(note.body,body)
  for (const asset of assets) assert.equal(await readNoteImage(root,{root,path:asset}),png)
})

test('oversized clipboard and draft images are rejected before decoding or writing',async()=>{
  const oversized={size:maxImageBytes+1}
  await assert.rejects(prepareImage(oversized as File),RangeError)
  await assert.rejects(saveImages([{png:oversized as Blob}],'/tmp','Quick Notes/n.md'),RangeError)
})
