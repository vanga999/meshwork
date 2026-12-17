import test, {type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readIdentity, writeIdentity } from '../src/runtime/library-profile.ts'

async function folder(t:TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(),'meshwork-profile-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}

const local = {nickname:' Vanga ', avatar:null, debugMode:true, notchEnabled:true,
  taskCalendar:{root:'/local',calendar:'privateID',minutes:25}}

test('profiles are library-specific, opt-in and exclude device settings',async t=>{
  const root=await folder(t)
  assert.equal(await readIdentity(root),null)
  const rev=await writeIdentity(root,local,null)
  assert.deepEqual(JSON.parse(await readFile(join(root,'meshwork.profile.json'),'utf8')),{nickname:'Vanga',avatar:null})
  assert.equal(await readIdentity(await folder(t)),null)
  await assert.rejects(writeIdentity(root,local,null),/changed/)
  const updated=await writeIdentity(root,{...local,nickname:'新昵称'},rev)
  assert.notEqual(updated,rev)
  await assert.rejects(writeIdentity(root,local,rev),/changed/)
  assert.equal((await readIdentity(root))?.data.nickname,'新昵称')
})

test('Swift and desktop share a 160px PNG and support removing it',async t=>{
  const root=await folder(t)
  const fixture=await readFile(new URL('../specs/fixtures/meshwork.profile.json',import.meta.url))
  await writeFile(join(root,'meshwork.profile.json'),fixture)
  const saved=await readIdentity(root)
  assert.deepEqual(saved?.data,JSON.parse(fixture.toString()))
  await writeIdentity(root,local,saved!.revision)
  assert.equal((await readIdentity(root))?.data.avatar,null)
})

test('unavailable, invalid and linked files are never overwritten',async t=>{
  for (const data of ['{',JSON.stringify(local),'x'.repeat(160001),JSON.stringify({nickname:'A',avatar:'data:image/png;base64,AAAA'})]) {
    const root=await folder(t)
    const file=join(root,'meshwork.profile.json')
    await writeFile(file,data)
    await assert.rejects(writeIdentity(root,local,null))
    assert.equal(await readFile(file,'utf8'),data)
  }
  const pending=await folder(t)
  await writeFile(join(pending,'.meshwork.profile.json.icloud'),'')
  await assert.rejects(writeIdentity(pending,local,null))
  const linked=await folder(t)
  await symlink(join(pending,'.meshwork.profile.json.icloud'),join(linked,'meshwork.profile.json'))
  await assert.rejects(readIdentity(linked))
})
