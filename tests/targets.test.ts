import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { changeLibrary, scanLibrary, writeNote } from '../src/runtime/library.ts'
import { saveTarget, trashSubtarget } from '../src/runtime/targets.ts'
import { dayKey, shiftDay } from '../src/shared/planner.ts'
import { targetView, needsReview, nextReview, relatedNotes, type TargetFields } from '../src/shared/targets.ts'

async function setup(t:TestContext) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'meshwork-targets-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}
const details:TargetFields={title:'入库',horizon:'Short',criteria:'10/10',state:'Active',due:'',next:dayKey(),parentId:null}
function create(root:string,value=details) {
  return saveTarget(root,{root,id:randomUUID(),revision:null,edit:{kind:'details',value}})
}
const review={day:dayKey(),stage:'联调',health:'At risk',summary:'8/10',obstacle:'',action:'复测',next:nextReview('Short'),evidence:[]}

test('calendar defaults and active reminders respect the local date',()=>{
  assert.equal(nextReview('Long','2028-01-31'),'2028-02-29')
  assert.equal(nextReview('Long','2026-12-31'),'2027-01-31')
  assert.equal(nextReview('Short','2026-12-31'),'2027-01-07')
  assert.ok(needsReview(details))
  assert.ok(needsReview({...details,next:'2020-01-01'}))
  assert.ok(!needsReview({...details,next:''}))
  for (const state of ['Paused','Stopped','Achieved'] as const) assert.ok(!needsReview({...details,state}))
})

test('hierarchy, revisions and root isolation survive reload',async t=>{
  const root=await setup(t), other=await setup(t)
  const parent=await create(root,{...details,horizon:'Long'})
  const child=await create(root,{...details,parentId:parent.id})
  const otherParent=await create(root)
  const edit={kind:'details',value:{...details,parentId:otherParent.id}}
  await assert.rejects(saveTarget(root,{...parent,root,edit}),/Reassign/)
  await assert.rejects(create(root,{...details,parentId:child.id}),/parent/)
  await assert.rejects(saveTarget(other,{...parent,root,edit}),/library changed/)
  const change={...child,root,edit:{kind:'details',value:{...details,state:'Achieved'}}}
  const done=await saveTarget(root,change)
  assert.equal(done.parentId,null)
  assert.equal(done.state,'Achieved')
  assert.deepEqual(done.changes,[])
  await assert.rejects(saveTarget(root,change),/changed/)
  const library=await scanLibrary(root)
  assert.equal(library.targets?.length,3)
  assert.equal(library.targets?.find(t=>t.id===parent.id)?.state,'Active')
  assert.deepEqual(library.folders,[])
  assert.deepEqual((await scanLibrary(other)).targets,[])
})

test('editing a legacy target preserves existing changes without appending more',async t=>{
  const root=await setup(t)
  const {revision,...data}=await create(root)
  const changes=[{at:data.created,before:{...details,title:'Old'},after:details}]
  await writeFile(join(root,'.meshwork','targets',data.id+'.json'),JSON.stringify({...data,changes}))
  const [target]=(await scanLibrary(root)).targets!
  const saved=await saveTarget(root,{root,...target,edit:{kind:'details',value:{...details,title:'New'}}})
  assert.equal(saved.title,'New')
  assert.deepEqual(saved.changes,changes)
})

test('same day reviews, historical entries and snapshots keep reminders independent',async t=>{
  const root=await setup(t)
  let target=await create(root)
  for (const summary of ['first','second']) {
    target=await saveTarget(root,{root,...target,edit:{kind:'review',value:{...review,summary}}})
  }
  target=await saveTarget(root,{root,...target,edit:{kind:'review',value:{...review,day:shiftDay(dayKey(),-1),next:''}}})
  assert.equal(target.next,review.next)
  assert.ok(!needsReview(target))
  assert.equal(target.reviews[2].historical,true)
  assert.equal(target.reviews[0].summary,'second')
  target=await saveTarget(root,{root,...target,edit:{kind:'details',value:{...details,criteria:'11/11'}}})
  assert.equal(target.reviews[0].criteria,'10/10')
  assert.equal(target.reviews.length,3)
})

test('nested folders, direct links and historical evidence follow moves without duplicates',async t=>{
  const root=await setup(t)
  const path='A/sub/test.md'
  const note=await writeNote(root,{root,path,revision:null,body:'test'})
  let target=await create(root)
  const links=[{kind:'note',path},{kind:'folder',path:'A'}]
  target=await saveTarget(root,{root,...target,edit:{kind:'links',value:[...links,...links]}})
  assert.equal(target.links.length,2)
  target=await saveTarget(root,{root,...target,edit:{kind:'review',value:{...review,evidence:[{path,title:'test',originalPath:path}]}}})
  await writeNote(root,{root,path:'A/second.md',body:'2',revision:null})
  await writeNote(root,{root,path:'AA/outside.md',body:'3',revision:null})
  assert.equal(relatedNotes(target.links,(await scanLibrary(root)).notes).length,2)
  const renamed=await changeLibrary(root,{root,kind:'rename',path:'A',name:'B'})
  assert.equal(renamed.targets![0].links[1].path,'B')
  const moved=await changeLibrary(root,{root,kind:'move',path:'B/sub/test.md',folder:'AA',revision:note.revision})
  target=moved.targets![0]
  assert.equal(target.links[0].path,'AA/test.md')
  target=await saveTarget(root,{root,...target,edit:{kind:'links',value:[]}})
  assert.equal(target.reviews[0].evidence[0].originalPath,path)
  assert.equal(target.reviews[0].evidence[0].path,'AA/test.md')
  assert.equal((await scanLibrary(root)).notes.length,3)
})

test('unreadable targets are isolated and symbolic links cannot redirect writes',async t=>{
  const root=await setup(t), other=await setup(t)
  await symlink(other,join(root,'.meshwork'))
  await assert.rejects(create(root),/Invalid targets/)
  await mkdir(join(other,'.meshwork','targets'),{recursive:true})
  const a=await create(other)
  const dir=join(other,'.meshwork','targets')
  await writeFile(join(dir,'broken.json'),'{')
  const id=randomUUID()
  await symlink(join(dir,a.id+'.json'),join(dir,id+'.json'))
  await assert.rejects(saveTarget(other,{root:other,id,revision:a.revision,edit:{kind:'details',value:details}}))
  const lib=await scanLibrary(other)
  assert.equal(lib.targets?.length,1)
  assert.equal(lib.skipped.length,2)
})

test('multiple subtargets stay under a standalone target across reload and review filters',async t=>{
  const root=await setup(t)
  const criteria='## 验收标准\n- [x] 入库\n- [ ] 出库'
  const parent=await create(root,{...details,criteria,next:'',state:'Paused'})
  const first=await create(root,{...details,parentId:parent.id})
  const second=await create(root,{...details,title:'出库',parentId:parent.id,state:'Achieved'})
  const all=(await scanLibrary(root)).targets!
  const view=targetView(all,first.id)
  assert.equal(view.group,'Paused')
  assert.equal(view.t.id,first.id)
  assert.equal(view.parent?.criteria,criteria)
  assert.deepEqual(view.list.map(x=>x.id),[parent.id])
  assert.deepEqual(targetView(all,first.id,'Active').list,[])
  assert.deepEqual(targetView(all,second.id,'Archive').list,[])
  const due=targetView(all,parent.id,'Due')
  assert.deepEqual(due.list.map(x=>x.id),[parent.id])
  assert.deepEqual(new Set(due.children.map(x=>x.id)),new Set([first.id,second.id]))
  assert.equal(targetView([first],first.id).t.id,first.id)
  await assert.rejects(saveTarget(root,{root,...parent,edit:{kind:'details',value:{...details,parentId:parent.id}}}),/parent/)
})

test('trashing a subtarget requires confirmation and preserves the parent and siblings',async t=>{
  const root=await setup(t)
  const parent=await create(root)
  const child=await create(root,{...details,parentId:parent.id})
  const sibling=await create(root,{...details,parentId:parent.id,state:'Achieved'})
  const input={root,id:child.id,parentId:parent.id,revision:child.revision,language:'zh-CN'}
  const trash=async (path:string)=>{
    assert.equal(path,join(root,'.meshwork','targets',child.id+'.json'))
    await rename(path,join(root,'trashed.json'))
  }
  assert.equal(await trashSubtarget(root,input,async()=>false,trash),false)
  assert.equal(await trashSubtarget(root,input,async (title,zh)=>{
    assert.equal(title,child.title)
    assert.equal(zh,true)
    return true
  },trash),true)
  const all=(await scanLibrary(root)).targets!
  assert.equal(all.length,2)
  assert.deepEqual(targetView(all,parent.id).children,[sibling])
})

test('subtarget trash rejects wrong libraries, top-level targets and edits during confirmation',async t=>{
  const root=await setup(t)
  const parent=await create(root)
  const child=await create(root,{...details,parentId:parent.id})
  const input={root,id:child.id,parentId:parent.id,revision:child.revision,language:'en'}
  const trash=async()=>assert.fail('unexpected trash')
  await assert.rejects(trashSubtarget(root,{...input,root:'other'},async()=>true,trash),/library changed/)
  await assert.rejects(trashSubtarget(root,{...input,id:parent.id,revision:parent.revision},async()=>true,trash),/changed/)
  await assert.rejects(trashSubtarget(root,input,async()=>{
    await saveTarget(root,{...input,edit:{kind:'review',value:review}})
    return true
  },trash),/changed/)
})
