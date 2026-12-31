import { defaultPersonalProfile, personalProfileSchema } from '../src/shared/personal-profile.ts'
import { saveShortcuts, trashNoteDetails, boardPreview, loadBoard, saveBoard, trashBoard } from '../src/runtime/library.ts'
import { boardLink, emptyBoard, linkedBoard, nextBoardPath } from '../src/shared/boards.ts'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { defaultLibrary, cloudLibrary, changeLibrary, scanLibrary, trashNote, writeNote } from '../src/runtime/library.ts'
import { noteTitle, noteEdit, noteBody, editableTitle, isAssetFolder, libraryFolders, actions, toggleAction, maxNoteBytes } from '../src/shared/library.ts'

async function library(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'meshwork-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('nested Unicode notes persist, reject collisions and detect external changes', async t => {
  const root = await library(t)
  const path = '周会/项目.md'
  const draft = { root, path, revision: null, body: '# 计划\n- [ ] 联调' }
  const note = await writeNote(root, draft)
  await assert.rejects(writeNote(root, draft), /already exists/)
  const next = await writeNote(root, { root, ...note, body: 'Updated' })
  const { notes } = await scanLibrary(root)
  assert.equal(notes[0].revision, next.revision)
  assert.equal(notes[0].body, 'Updated')
  await writeFile(join(root,path), 'Other Mac')
  await assert.rejects(writeNote(root, { root, ...next }), /changed outside/)
  assert.equal(await readFile(join(root,path), 'utf8'), 'Other Mac')
})

test('rejects unexpected folders, links, hidden paths, traversal and stale library writes', async t => {
  const root = await library(t)
  const other = await library(t)
  await writeFile(join(other, 'outside.md'), 'private')
  await symlink(other, join(root, 'shortcut'))
  await symlink(join(other, 'outside.md'), join(root, 'link.md'))
  const note = { root, revision: null, body: 'text', path: 'test.md' }
  for (const path of ['shortcut/x.md','link.md','../escape.md','/tmp/escape.md','.git/x.md','a.txt','dir/../test.md']) {
    await assert.rejects(writeNote(root, { ...note, path }))
  }
  await assert.rejects(writeNote(other, note))
  assert.deepEqual((await scanLibrary(root)).notes, [])
  assert.equal(await readFile(join(other, 'outside.md'), 'utf8'), 'private')
})

test('invalid UTF-8, placeholders and oversized files are skipped without stopping other reads', async t => {
  const root = await library(t)
  await writeFile(join(root,'binary.md'), Buffer.from([255]))
  await writeFile(join(root,'.remote.md.icloud'), '')
  await writeFile(join(root,'big.md'), Buffer.alloc(maxNoteBytes + 1))
  await writeFile(join(root,'real.md'), 'hello')
  await assert.rejects(writeNote(root, { root, path: 'remote.md', revision: null, body: 'draft' }), /Download/)
  const result = await scanLibrary(root)
  assert.equal(result.skipped.length, 3)
  assert.equal(result.notes.length, 1)
  assert.equal(result.notes[0].body, 'hello')
})

test('actions outside fenced blocks toggle only one checkbox, preserving CRLF', () => {
  const body = '~~~\n- [ ] example\n~~~\n- [X] one\r\n  - [ ] two\r\n'
  const list = actions(body)
  assert.deepEqual(list.map(i => i.text), ['one','two'])
  assert.equal(toggleAction(body,list[1]), body.replace('[ ] two', '[x] two'))
})

test('trash requires confirmation, rechecks after the prompt and only targets the selected note', async t => {
  const root = await library(t)
  const note = await writeNote(root,{ root, path:'会议/计划.md', body:'- [ ] plan', revision:null })
  const target = { root, path:note.path, revision:note.revision }
  const calls: string[] = []
  const move = async (path:string) => { calls.push(path) }
  assert.equal(await trashNote(root,target,async () => false,move),false)
  await assert.rejects(trashNote(root,target,async () => {
    await writeFile(join(root,note.path),'Other device')
    return true
  },move),/changed on disk/)
  assert.deepEqual(calls,[])
  const updated = (await scanLibrary(root)).notes[0]
  assert.equal(await trashNote(root,{root,...updated},async () => true,move),true)
  assert.deepEqual(calls,[join(root,note.path)])
})

test('trash rejects stale roots, traversal, links and missing revisions; failed trash keeps the file', async t => {
  const root = await library(t)
  const note = await writeNote(root,{root,path:'keep.md',body:'data',revision:null})
  const input = {root,...note}
  await symlink(join(root,note.path),join(root,'link.md'))
  let prompts = 0
  for (const bad of [{root:root+'x'},{path:'../keep.md'},{path:'link.md'},{revision:null},{path:'.hidden.md'}]) {
    await assert.rejects(trashNote(root,{...input,...bad},async () => { prompts++; return true },async () => {}))
  }
  assert.equal(prompts,0)
  await assert.rejects(trashNote(root,input,async () => true,async () => { throw Error('Trash unavailable') }),/Trash unavailable/)
  assert.equal(await readFile(join(root,note.path),'utf8'),'data')
})

test('quick drawings get distinct files in the selected folder and reopen after a rescan', async t => {
  const root = await library(t)
  const base = 'notes/画板 2026-12-18'
  for (const suffix of ['', ' 2']) {
    const path = nextBoardPath(base,(await scanLibrary(root)).boards)
    assert.equal(path,base + suffix + '.excalidraw')
    await saveBoard(root,{root,path,body:emptyBoard,revision:null})
  }
  const {boards} = await scanLibrary(root)
  assert.equal(boards.length,2)
  for (const {path} of boards) assert.equal((await loadBoard(root,{root,path})).body,emptyBoard)
})

test('trash only confirmed standalone drawings and reject changes during confirmation', async t => {
  const root = await library(t)
  const path = 'notes/sub/流程.excalidraw'
  const board = await saveBoard(root,{root,path,body:emptyBoard,revision:null})
  const input = {root,path,modified:board.modified,language:'zh-CN'}
  const removed: string[] = []
  const trash = async (file:string) => { removed.push(file); await rm(file) }
  const yes = async () => true
  assert.equal(await trashBoard(root,input,async () => false,trash),false)
  await assert.rejects(trashBoard(root,{...input,path:'notes/assets/'+crypto.randomUUID()+'.excalidraw'},yes,trash),/embedded/)
  await assert.rejects(trashBoard(root,{...input,modified:0},yes,trash),/changed/)
  await assert.rejects(trashBoard(root,{...input,root:root+'-old'},yes,trash),/relative/)
  await assert.rejects(trashBoard(root,input,async () => {
    await saveBoard(root,{root,...board,body:emptyBoard+' '})
    return true
  },trash),/changed/)
  assert.deepEqual(removed,[])
  const saved = await saveBoard(root,{root,...await loadBoard(root,input),body:emptyBoard})
  assert.equal(await trashBoard(root,{...input,modified:saved.modified},yes,trash),true)
  assert.deepEqual(removed,[join(root,path)])
  assert.equal((await scanLibrary(root)).boards.length,0)
  const fresh = await saveBoard(root,{root,path,body:emptyBoard,revision:null})
  assert.equal(await trashBoard(root,{...input,modified:fresh.modified},yes,trash),true)
})

test('move a standalone drawing without rewriting its scene or overwriting another file', async t => {
  const root = await library(t)
  const path = 'notes/设计.excalidraw'
  const body = JSON.stringify({...JSON.parse(emptyBoard),appState:{name:'assets/diagram.png'},padding:' '.repeat(maxNoteBytes)})
  const board = await saveBoard(root,{root,path,body,revision:null})
  const move = {root,path,revision:board.revision,kind:'move',folder:'new/sub'}
  await assert.rejects(changeLibrary(root,{...move,revision:'0'.repeat(64)}),/changed/)
  await assert.rejects(changeLibrary(root,{...move,folder:'../outside'}))
  const target = 'new/sub/设计.excalidraw'
  const index = await changeLibrary(root,move)
  assert.deepEqual(index.boards.map(b=>b.path),[target])
  assert.equal((await loadBoard(root,{root,path:target})).body,body)
  const other = await saveBoard(root,{root,path,body:emptyBoard,revision:null})
  await assert.rejects(changeLibrary(root,{...move,revision:other.revision}),/already exists/)
  assert.equal((await loadBoard(root,{root,path:target})).body,body)
  assert.equal((await loadBoard(root,{root,path})).body,emptyBoard)
  const embedded = 'notes/assets/'+crypto.randomUUID()+'.excalidraw'
  await saveBoard(root,{root,path:embedded,body:emptyBoard,revision:null})
  await assert.rejects(changeLibrary(root,{...move,path:embedded,revision:other.revision}),/embedded/)
})

test('drawing scenes stay outside the Markdown index and detect competing edits', async t => {
  const root = await library(t)
  const path = '生产线/流程 (A).excalidraw'
  const draft = {root,path,body:emptyBoard,revision:null}
  const board = await saveBoard(root,draft)
  await assert.rejects(saveBoard(root,draft),/already exists/)
  const {boards,notes} = await scanLibrary(root)
  assert.deepEqual(notes,[])
  assert.deepEqual(boards.map(b => b.path),[path])
  assert.ok(!('body' in boards[0]))
  const href = boardLink('流程 (A).excalidraw').split('](').at(-1)!.trim().slice(0,-1)
  assert.equal(linkedBoard('生产线/方案.md',href,boards)?.path,path)
  assert.equal(linkedBoard('方案.md','../'+path,boards),undefined)
  const body = JSON.stringify({...JSON.parse(emptyBoard),files:{image:'x'.repeat(maxNoteBytes)}})
  const saved = await saveBoard(root,{root,...board,body})
  assert.deepEqual(await loadBoard(root,{root,path}).then(b=>b.body),body)
  await assert.rejects(saveBoard(root,{root,...board}),/changed outside/)
  assert.equal((await loadBoard(root,{root,path})).revision,saved.revision)
})

test('drawing attachment previews track revisions and preserve unrelated PNGs', async t => {
  const root = await library(t)
  const path = '附件/assets/'+crypto.randomUUID()+'.excalidraw'
  const target = {root,path}
  const preview = 'iVBORw0KGgo='
  const board = await saveBoard(root,{...target,revision:null,body:emptyBoard,preview})
  assert.equal(await boardPreview(root,target),preview)
  const body = JSON.stringify({...JSON.parse(emptyBoard),elements:[{type:'rectangle',id:'r'}]})
  const next = await saveBoard(root,{root,...board,body,preview})
  await assert.rejects(saveBoard(root,{root,...board,preview}),/changed outside/)
  await writeFile(join(root,path+'.png'),'personal')
  const result = await saveBoard(root,{root,...next,body:emptyBoard,preview})
  assert.ok(result.previewError)
  assert.equal((await loadBoard(root,target)).body,emptyBoard)
  assert.equal(await readFile(join(root,path+'.png'),'utf8'),'personal')
  await assert.rejects(boardPreview(root,target))
})

test('drawing APIs reject stale roots, traversal, symlinks and malformed scenes', async t => {
  const root = await library(t)
  const other = await library(t)
  await symlink(other,join(root,'linked'))
  const input = {root,path:'a.excalidraw',body:emptyBoard,revision:null}
  for (const bad of [{root:other},{path:'../a.excalidraw'},{path:'linked/a.excalidraw'},{path:'a.md'},{path:'.private/a.excalidraw'}]) {
    await assert.rejects(saveBoard(root,{...input,...bad}))
    await assert.rejects(loadBoard(root,{...input,...bad}))
  }
  for (const body of ['null','{}','invalid',emptyBoard.replace('[]','[null]')]) {
    await assert.rejects(saveBoard(root,{...input,body}))
  }
  await assert.rejects(writeNote(root,input))
})

test('default to iCloud Drive/Meshwork only for a fresh library with a real drive', async t => {
  const home = await library(t)
  const local = join(home,'local')
  assert.equal(await defaultLibrary(local,home),local)
  const drive = join(home,'Library/Mobile Documents/com~apple~CloudDocs')
  await mkdir(drive,{recursive:true})
  assert.equal(await defaultLibrary(local,home),join(drive,'Meshwork'))
  assert.equal(await cloudLibrary(home),join(drive,'Meshwork'))
  await writeFile(join(local,'mine.md'),'keep')
  assert.equal(await defaultLibrary(local,home),local)
  assert.equal(await defaultLibrary(local),local)
})

test('create, rename, move and delete empty library folders without losing note revisions', async t => {
  const root = await library(t)
  const change = (kind:string,path:string,extra = {}) => changeLibrary(root,{root,kind,path,...extra})
  assert.deepEqual((await change('create','项目/设计')).folders,['项目','项目/设计'])
  const saved = await writeNote(root,{root,path:'项目/设计/笔记.md',revision:null,body:'内容'})
  await assert.rejects(change('remove','项目/设计'),/empty/)
  await change('create','资料')
  await assert.rejects(change('rename','项目',{name:'资料'}),/in use/)
  const renamed = await change('rename','项目',{name:'方案'})
  const path = '方案/设计/笔记.md'
  assert.equal(renamed.notes[0].path,path)
  await assert.rejects(change('move',path,{folder:'资料',revision:'0'.repeat(64)}),/changed/)
  const moved = await change('move',path,{folder:'资料',revision:saved.revision})
  assert.deepEqual(moved.notes.map(n => n.path),['资料/笔记.md'])
  assert.equal(moved.notes[0].revision,saved.revision)
  assert.deepEqual((await change('remove','方案/设计')).folders,['方案','资料'])
  await writeNote(root,{root,path:'笔记.md',revision:null,body:'existing'})
  await assert.rejects(change('move','资料/笔记.md',{folder:'',revision:saved.revision}),/already exists/)
  assert.equal(await readFile(join(root,'笔记.md'),'utf8'),'existing')
  assert.equal(await readFile(join(root,'资料/笔记.md'),'utf8'),'内容')
})

test('folder renames preserve case changes without bypassing iCloud conflicts',async t => {
  const root = await library(t)
  const note = await writeNote(root,{root,path:'work/tesla/n.md',revision:null,body:'first'})
  const rename = {kind:'rename',root,path:'work/tesla',name:'Tesla'}
  const pending = join(root,'work/.Tesla.icloud')
  await writeFile(pending,'pending')
  await assert.rejects(changeLibrary(root,rename),/in use/)
  await rm(pending)
  await assert.rejects(changeLibrary(root,{...rename,name:'tesla'}),/in use/)
  const renamed = await changeLibrary(root,rename)
  assert.deepEqual(renamed.folders,['work','work/Tesla'])
  assert.equal(renamed.notes[0].path,'work/Tesla/n.md')
  assert.equal(renamed.notes[0].revision,note.revision)
})

test('folder operations reject stale roots, links, traversal and iCloud collisions',async t => {
  const root = await library(t)
  const other = await library(t)
  await symlink(other,join(root,'link'))
  for (const path of ['','../outside','link/child','.hidden','node_modules','/abs','x//y']) {
    await assert.rejects(changeLibrary(root,{root,kind:'create',path}))
  }
  await assert.rejects(changeLibrary(root,{root:other,kind:'create',path:'folder'}))
  await assert.rejects(changeLibrary(root,{root,kind:'remove',path:'link'}))
  const note = await writeNote(root,{root,path:'folder/n.md',revision:null,body:'first'})
  await writeFile(join(root,'.n.md.icloud'),'pending')
  for (const folder of ['','link','../outside']) {
    await assert.rejects(changeLibrary(root,{kind:'move',root,...note,folder}))
  }
  await assert.rejects(changeLibrary(root,{kind:'rename',root,path:'folder',name:'../target'}))
  assert.equal(await readFile(join(root,note.path),'utf8'),'first')
})

test('moved notes resolve a unique generated drawing inside the same library', () => {
  const href = 'assets/'+crypto.randomUUID()+'.excalidraw'
  const board = {path:'old/'+href,modified:1}
  assert.equal(linkedBoard('new/n.md',href,[board]),board)
  assert.equal(linkedBoard('new/n.md',href,[board,{...board,path:'other/'+href}]),undefined)
})

test('folder navigation hides assets trees without hiding their parent or losing attachments', async t => {
  const root=await library(t)
  const path='training/assets/'+crypto.randomUUID()+'.excalidraw'
  await saveBoard(root,{root,path,revision:null,body:emptyBoard})
  await mkdir(join(root,'assets'))
  await mkdir(join(root,'training','my-assets'))
  await writeNote(root,{root,path:'training/assets/nested/info.md',body:'test',revision:null})
  const index=await scanLibrary(root)
  assert.deepEqual(libraryFolders(index),['training/','training/my-assets/'])
  assert.deepEqual(index.folders.filter(f=>!isAssetFolder(f)).sort(),['training','training/my-assets'])
  assert.ok(index.boards.some(b=>b.path===path))
  assert.ok(index.notes.some(n=>n.path==='training/assets/nested/info.md'))
  assert.equal((await loadBoard(root,{root,path})).body,emptyBoard)
})

test('trash confirmation details are opt-in for new and existing profiles', () => {
  const legacy = {nickname:'Local user',avatar:null}
  const note = {path:'Inbox/example.md',body:'- [ ] test',modified:0,revision:'test'}
  assert.equal(defaultPersonalProfile.debugMode,false)
  assert.equal(personalProfileSchema.parse(legacy).debugMode,false)
  assert.deepEqual(trashNoteDetails('/private',note,false),{})
  const saved = personalProfileSchema.parse(JSON.parse(JSON.stringify({...legacy,debugMode:true})))
  const {detail} = trashNoteDetails('/private',note,saved.debugMode)
  assert.ok(detail?.includes(join('/private',note.path)))
  assert.match(detail!,/1 action item/)
  assert.match(detail!,/iCloud/)
})

test('tags survive reload, edits and moves independently of Markdown headings',async t=>{
  const root=await library(t)
  const body='# 周会\r\n## Plan\r\n#legacy\r\n- [ ] 联调\r\n'
  const note=await writeNote(root,{root,path:'notes.md',body,revision:null})
  assert.equal(note.tags,undefined)
  const tags=['英语学习','Weekly review','pre--test']
  const tagged=await writeNote(root,{root,...note,tags:[...tags,'英语学习']})
  assert.notEqual(note.revision,tagged.revision)
  assert.deepEqual(tagged.tags,tags)
  assert.equal(tagged.body,body)
  await assert.rejects(writeNote(root,{root,...note,tags:[]}),/changed outside/)
  const edited=await writeNote(root,{root,...tagged,body:toggleAction(body,actions(body)[0])})
  await mkdir(join(root,'Folder'))
  await changeLibrary(root,{root,...edited,kind:'move',folder:'Folder'})
  const [moved]=(await scanLibrary(root)).notes
  assert.deepEqual(moved.tags,tags)
  assert.equal(moved.body,body.replace('[ ]','[x]'))
  await writeNote(root,{root,...moved,tags:[]})
  assert.equal(await readFile(join(root,moved.path),'utf8'),moved.body)
})

test('invalid tags cannot alter Markdown and metadata counts toward the size limit',async t=>{
  const root=await library(t)
  const input={root,path:'test.md',revision:null,body:'# Title\n<!--meshwork-tags: [bad]-->'}
  for(const tag of ['#tag','a/b',' ','bad\nline','-->','x'.repeat(65)]) {
    await assert.rejects(writeNote(root,{...input,tags:[tag]}))
  }
  await assert.rejects(writeNote(root,{...input,body:'a'.repeat(maxNoteBytes),tags:['test']}),/1 MiB/)
  assert.equal((await writeNote(root,input)).body,input.body)
})

test('blank notes retain an empty title across reloads and can be named later',async t=>{
  const root=await library(t)
  for (const path of ['notes/Note-a.md','notes/Note-b.md']) {
    await writeNote(root,{root,path,revision:null,...noteEdit({path,body:''},'',''),tags:['work']})
  }
  const {notes}=await scanLibrary(root)
  assert.equal(notes.length,2)
  for (const note of notes) {
    assert.equal(editableTitle(note),'')
    assert.equal(noteTitle(note),'Untitled')
    assert.equal(noteBody(note),'')
    assert.deepEqual(note.tags,['work'])
  }
  const [first,second]=notes
  await writeNote(root,{root,...first,...noteEdit(first,'','正文')})
  const loaded=(await scanLibrary(root)).notes.find(n=>n.path===first.path)!
  assert.equal(editableTitle(loaded),'')
  await writeNote(root,{root,...loaded,...noteEdit(loaded,'补写标题',noteBody(loaded))})
  const again=(await scanLibrary(root)).notes
  assert.equal(editableTitle(again.find(n=>n.path===first.path)!),'补写标题')
  assert.equal(noteBody(again.find(n=>n.path===first.path)!),'正文')
  assert.equal(editableTitle(again.find(n=>n.path===second.path)!), '')
})

test('note title is independent of section headings, tags and the linked path',async t=>{
  const root=await library(t)
  const path='training/BJJ动作整理.md'
  const fresh=await writeNote(root,{root,path,revision:null,...noteEdit({path,body:''},'BJJ动作整理','')})
  assert.equal(fresh.body,'')
  const body='# 站立摔法\r\n\r\n- [ ] 抱单腿摔'
  const title='BJJ 新标题 --> "训练"'
  const edited=await writeNote(root,{root,...fresh,...noteEdit(fresh,title,body),tags:['mma']})
  const [loaded]=(await scanLibrary(root)).notes
  assert.equal(loaded.path,path)
  assert.equal(noteTitle(loaded),title)
  assert.equal(noteBody(loaded),body)
  assert.deepEqual(loaded.tags,['mma'])
  const checked=await writeNote(root,{root,...edited,body:toggleAction(body,actions(body)[0])})
  const [moved]=(await changeLibrary(root,{root,...checked,kind:'move',folder:''})).notes
  assert.equal(editableTitle(moved),title)
  assert.equal(noteBody(moved),body.replace('[ ]','[x]'))
  await assert.rejects(writeNote(root,{root,...moved,title:'first\nsecond'}))
})

test('only legacy duplicate titles and calendar titles are separated from the editor',()=>{
  const path='training/BJJ动作整理.md'
  const section='# 站立摔法\n\n- 抱单腿摔'
  const legacy={path,body:'# BJJ动作整理\n\n'+section}
  assert.equal(noteBody(legacy),section)
  assert.equal(noteBody({path,body:section}),section)
  assert.equal(noteTitle({path,body:section}),'BJJ动作整理')
  assert.equal(noteBody({...legacy,title:'BJJ动作整理'}),legacy.body)
  const calendar={path:'Meetings/'+'a'.repeat(32)+'.md',body:'# 周会\n\n'+section}
  assert.equal(noteBody(calendar),section)
  assert.equal(noteEdit(calendar,'例会',noteBody(calendar)).body,'# 例会\n\n'+section)
})

test('renaming a tag across folders preserves titles, bodies, tag order and unrelated files',async t=>{
  const root=await library(t)
  const body='2027\r\n- [ ] #2027'
  const notes=[]
  for (const path of ['a.md','folder/b.md']) {
    notes.push(await writeNote(root,{root,path,revision:null,body,title:'2027',tags:['first','2027','last']}))
  }
  const untouched=await writeNote(root,{root,path:'c.md',revision:null,body,tags:['2027x']})
  const next=await changeLibrary(root,{kind:'renameTag',root,from:'2027',to:' 年度规划 ',notes})
  for (const {path} of notes) {
    const saved=next.notes.find(n=>n.path===path)!
    assert.deepEqual(saved.tags,['first','年度规划','last'])
    assert.equal(saved.title,'2027')
    assert.equal(saved.body,body)
  }
  assert.equal(next.notes.find(n=>n.path==='c.md')?.revision,untouched.revision)
})

test('tag rename checks duplicates, scope and revisions before changing any file',async t=>{
  const root=await library(t)
  const input={root,revision:null,body:'body',tags:['old','taken']}
  const a=await writeNote(root,{...input,path:'a.md'})
  const b=await writeNote(root,{...input,path:'b.md'})
  const change={kind:'renameTag',root,from:'old',to:'new',notes:[a,b]}
  for (const to of ['taken',' ','invalid/name']) await assert.rejects(changeLibrary(root,{...change,to}))
  await assert.rejects(changeLibrary(root,{...change,root:root+'/elsewhere'}))
  await assert.rejects(changeLibrary(root,{...change,notes:[a]}))
  const external=await writeNote(root,{root,...b,body:'external'})
  await assert.rejects(changeLibrary(root,change),/changed on disk/)
  const next=await scanLibrary(root)
  assert.equal(next.notes.find(n=>n.path===a.path)?.revision,a.revision)
  assert.equal(next.notes.find(n=>n.path===b.path)?.revision,external.revision)
})

test('unavailable iCloud notes prevent a partial tag rename',async t=>{
  const root=await library(t)
  const note=await writeNote(root,{root,path:'a.md',revision:null,body:'body',tags:['old']})
  await writeFile(join(root,'.pending.md.icloud'),'')
  await assert.rejects(changeLibrary(root,{kind:'renameTag',root,from:'old',to:'new',notes:[note]}),/unavailable/)
  assert.equal((await scanLibrary(root)).notes[0].revision,note.revision)
})

test('desktop shares the Swift fixture, detects concurrent changes and preserves missing documents',async t=>{
  const root=await library(t)
  const file=join(root,'meshwork.shortcuts.json')
  const fixture=JSON.parse(await readFile('specs/fixtures/meshwork.shortcuts.json','utf8'))
  const first=await saveShortcuts(root,{root,revision:null,data:fixture})
  assert.deepEqual((await scanLibrary(root)).shortcuts,first)
  const updated={...fixture,pins:['docs/流程.excalidraw',...fixture.pins]}
  await writeFile(file,JSON.stringify(updated))
  await assert.rejects(saveShortcuts(root,{root,revision:first.revision,data:fixture}))
  await assert.rejects(saveShortcuts(root,{root,revision:null,data:fixture}))
  const next=(await scanLibrary(root)).shortcuts!
  assert.deepEqual(next.data,updated)
  await assert.rejects(saveShortcuts(root,{root:root+'x',revision:next.revision,data:fixture}))
  for (const bad of [{version:2},{pins:['../a.md']},{pins:['../x.excalidraw']},{pins:['x.png']},{favorites:['x.excalidraw']},{favorites:['a.md','a.md']},{icons:{'a.md':'bad'}},{recentLimit:20}]) {
    await assert.rejects(saveShortcuts(root,{root,revision:next.revision,data:{...fixture,...bad}}))
  }
  await saveShortcuts(root,{root,revision:next.revision,data:fixture})
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),fixture)
})

test('unavailable shortcuts cannot be replaced or block note scanning',async t=>{
  const root=await library(t)
  const path=join(root,'meshwork.shortcuts.json')
  const data={version:1,favorites:[],pins:[],icons:{}}
  await writeFile(join(root,'a.md'),'original')
  for (const target of [join(root,'.meshwork.shortcuts.json.icloud'),path]) {
    await writeFile(target,'invalid')
    const libraryState=await scanLibrary(root)
    assert.equal(libraryState.shortcutsUnavailable,true)
    assert.equal(libraryState.notes[0].body,'original')
    await assert.rejects(saveShortcuts(root,{root,revision:null,data}))
    await rm(target)
  }
  await symlink(join(root,'a.md'),path)
  await assert.rejects(saveShortcuts(root,{root,revision:null,data}))
  assert.equal(await readFile(join(root,'a.md'),'utf8'),'original')
})

test('drawing rename stays in its folder and rejects collisions, stale changes and attachment paths',async t=>{
  const root=await library(t)
  const path='notes/Old.excalidraw'
  const original=await saveBoard(root,{root,path,body:emptyBoard,revision:null})
  const rename={root,path,revision:original.revision,kind:'renameBoard',name:'流程图'}
  await saveBoard(root,{root,path:'notes/Taken.excalidraw',body:emptyBoard+' ',revision:null})
  for (const name of ['Taken','../escape','sub/other','  ','.hidden']) {
    await assert.rejects(changeLibrary(root,{...rename,name}))
  }
  await assert.rejects(changeLibrary(root,{...rename,revision:'0'.repeat(64)}),/changed/)
  const embedded='notes/assets/'+crypto.randomUUID()+'.excalidraw'
  await saveBoard(root,{root,path:embedded,body:emptyBoard,revision:null})
  await assert.rejects(changeLibrary(root,{...rename,path:embedded}),/embedded/)
  const next=await changeLibrary(root,rename)
  assert.equal(next.boards.some(b=>b.path===path),false)
  assert.equal((await loadBoard(root,{root,path:'notes/流程图.excalidraw'})).body,emptyBoard)
  assert.equal((await loadBoard(root,{root,path:'notes/Taken.excalidraw'})).body,emptyBoard+' ')
})

test('drawing tags stay with the scene through autosave, copy, rename and move', async t=>{
  const root=await library(t)
  const path='Sketch.excalidraw'
  const tags=Array.from({length:100},(_,i)=>'训练计划'+i)
  const board=await saveBoard(root,{root,path,revision:null,body:emptyBoard,tags:[...tags,tags[0]]})
  assert.deepEqual(board.tags,tags)
  const scene=JSON.parse(emptyBoard)
  scene.elements=[{type:'rectangle',id:'box'}]
  const saved=await saveBoard(root,{root,...board,body:JSON.stringify(scene)})
  const copy=await saveBoard(root,{root,path:'Copy.excalidraw',revision:null,body:saved.body})
  assert.deepEqual(copy.tags,tags)
  await changeLibrary(root,{root,kind:'renameBoard',path,revision:saved.revision,name:'战术'})
  const next=await changeLibrary(root,{root,kind:'move',path:'战术.excalidraw',revision:saved.revision,folder:'训练'})
  assert.deepEqual(next.boards.map(b=>b.tags),[tags,tags])
  const opened=await loadBoard(root,{root,path:'训练/战术.excalidraw'})
  assert.deepEqual(opened.tags,tags)
  const cleared=await saveBoard(root,{root,...opened,tags:[]})
  assert.deepEqual(JSON.parse(cleared.body),scene)
  assert.equal((await scanLibrary(root)).boards.find(b=>b.path===opened.path)?.tags,undefined)
  await assert.rejects(saveBoard(root,{root,...cleared,tags:['bad/tag']}))
})

test('rename a shared tag across notes and standalone drawings, excluding embedded drawings',async t=>{
  const root=await library(t)
  const note=await writeNote(root,{root,path:'Note.md',revision:null,body:'Text',tags:['计划']})
  const board=await saveBoard(root,{root,path:'Plan.excalidraw',revision:null,body:emptyBoard,tags:['计划','训练']})
  const attachment=await saveBoard(root,{root,path:'assets/'+crypto.randomUUID()+'.excalidraw',revision:null,body:emptyBoard,tags:['计划']})
  assert.equal(attachment.body,emptyBoard)
  const change={root,kind:'renameTag',from:'计划',to:'安排',notes:[note],boards:[board]}
  await assert.rejects(changeLibrary(root,{...change,boards:[]}),/changed/)
  await assert.rejects(changeLibrary(root,{...change,to:'训练'}),/exists/)
  const result=await changeLibrary(root,change)
  assert.deepEqual(result.notes[0].tags,['安排'])
  const updated=result.boards.find(b=>b.path===board.path)!
  assert.deepEqual(updated.tags,['安排','训练'])
  assert.equal(result.boards.find(b=>b.path===attachment.path)?.tags,undefined)
  const last=await changeLibrary(root,{...change,notes:[],boards:[updated],from:'训练',to:'对抗'})
  assert.deepEqual(last.boards.find(b=>b.path===board.path)?.tags,['安排','对抗'])
})
