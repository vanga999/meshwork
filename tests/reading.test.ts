import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp,realpath,symlink,writeFile,readFile,rename,rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { saveBook,listBooks,readBook,trashBook } from '../src/runtime/books.ts'
import { fetchReading,publicAddress,readingAddress } from '../src/runtime/reading.ts'
import { noteUrl } from '../src/renderer/note-link.ts'
import { updateRss } from '../src/runtime/rss.ts'
import { changes,lightweight,mergeFeed,syncedShelf } from '../src/renderer/rss-state.ts'
import { markId } from '../src/shared/rss.ts'
import type { Entry } from '../src/renderer/reading-data.ts'

test('books preserve source bytes and reject stale progress from another device',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'meshwork-books-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const book={version:1,id:randomUUID(),revision:randomUUID(),format:'PDF',title:'Demo',author:'',date:1,page:1,count:5,clips:[]}
  const data=new TextEncoder().encode('%PDF-test').buffer
  assert.deepEqual((await listBooks(root,root)).books,[])
  await saveBook(root,{root,book,previous:null,data})
  assert.deepEqual(await readBook(root,{root,...book}),Buffer.from(data))
  await assert.rejects(saveBook(root,{root,book,previous:null,data}))
  const changed={...book,page:3,revision:randomUUID()}
  await saveBook(root,{root,book:changed,previous:book.revision})
  await assert.rejects(saveBook(root,{root,book:{...book,page:4,revision:randomUUID()},previous:book.revision}),/progress changed/)
  await assert.rejects(saveBook(root,{root:root+'2',book:changed,previous:book.revision}),/Library changed/)
  await assert.rejects(readBook(root,{root,id:'../escape',format:'PDF'}))
  await writeFile(join(root,'Books','broken.book.json'),'{}')
  const {books,skipped}=await listBooks(root,root)
  assert.deepEqual(books,[changed])
  assert.deepEqual(skipped,['broken.book.json'])
  assert.deepEqual(await readFile(join(root,'Books',book.id+'.pdf')),Buffer.from(data))
  const link='meshwork://read/'+book.id+'/3'
  assert.equal(noteUrl(link),link)
  assert.equal(noteUrl(link+'/../'),undefined)
})

test('book directory cannot redirect reads outside the library',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'meshwork-books-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await symlink(tmpdir(),join(root,'Books'))
  await assert.rejects(listBooks(root,root),/folder changed/)
})

test('feed requests reject local addresses, non-web schemes and embedded credentials',async()=>{
  for (const address of ['127.0.0.1','10.1.2.3','169.254.169.254','::1','::ffff:192.168.1.1','fe80::1'])
    assert.equal(publicAddress(address),false)
  for (const url of ['file:///tmp','http://127.1/','http://[::1]/','https://a:b@example.com/','https://example.com:1234'])
    await assert.rejects(fetchReading(url))
})

test('reading resolves HTTPS proxy aliases without treating reserved addresses as public',async()=>{
  const google=new URL('https://blog.google/technology/ai/rss/')
  const alias={address:'198.18.0.106',family:4}
  const direct={address:'8.8.8.8',family:4}
  assert.equal(publicAddress(alias.address),false)
  assert.equal(readingAddress(google,[alias]),alias)
  assert.equal(readingAddress(google,[alias,direct]),direct)
  for (const url of ['http://blog.google','https://198.18.0.106','https://localhost','https://device.local','https://a.internal'])
    assert.throws(()=>readingAddress(new URL(url),[alias]),/Public websites only/)
  for (const address of ['127.0.0.1','192.168.1.2','169.254.169.254','198.19.0.1','::ffff:198.18.0.106'])
    assert.throws(()=>readingAddress(google,[{address,family:address.includes(':')?6:4}]),/Public websites only/)
  await assert.rejects(fetchReading('https://198.18.0.106'),/Public websites only/)
})


test('RSS migration saves subscriptions and read IDs, retaining only explicit references locally',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'meshwork-rss-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const source={url:'https://example.org/rss',title:'Feed',group:'News',error:'temporary'}
  const entry:Entry={id:randomUUID(),format:'RSS',feed:source.url,key:'one',page:1,count:1,title:'Article',
    author:'Writer',date:1234,body:'Private cached text',full:true,clips:[],read:true}
  const bookmark={...entry,id:randomUUID(),later:true,key:'two',url:'https://example.org/bookmark'}
  const legacy={items:[entry,bookmark],sources:[source]}
  const state=await updateRss(root,{...changes(root,{items:[],sources:[]},legacy),migrate:true})
  assert.equal(state.sources[0].group,'News')
  assert.equal(state.read.length,2)
  const file=await readFile(join(root,'meshwork.rss.json'),'utf8')
  assert.doesNotMatch(file,/Private cached text|Article|temporary|bookmark/)
  const local=lightweight(legacy)
  assert.deepEqual(local.items.map(i=>i.id),[bookmark.id])
  assert.equal(local.items[0].body,undefined)
  assert.equal(local.items[0].full,undefined)
  assert.equal(local.items[0].url,bookmark.url)
  const fresh=mergeFeed(syncedShelf(local,state),source,[{...entry,id:randomUUID(),read:false,full:false,body:'New text'},
    {...bookmark,id:randomUUID(),later:false,body:'Updated'}],new Set(state.read.map(markId)))
  assert.equal(fresh.items[0].read,true)
  assert.equal(fresh.items[1].id,bookmark.id)
  assert.equal(fresh.items[1].later,true)
  assert.equal(fresh.items[1].body,'Updated')
  await updateRss(root,{root,put:[{...source,group:'Remote'}]})
  const merged=await updateRss(root,{root,marks:[{feed:source.url,key:'one',read:false}]})
  assert.equal(merged.sources[0].group,'Remote')
  assert.deepEqual(merged.read,[{feed:source.url,key:'two'}])
  assert.equal((await updateRss(root,{root,remove:[source.url]})).sources.length,0)
  await assert.rejects(updateRss(root,{root:root+'/other'}),/Library changed/)
  await writeFile(join(root,'.meshwork.rss.json.icloud'),'')
  await assert.rejects(updateRss(root,{root}),/Download/)
})

test('book trash confirms, checks revisions, rolls back provider failures and keeps both files recoverable',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'meshwork-trash-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const book={version:1,id:randomUUID(),revision:randomUUID(),format:'PDF',title:'A book',author:'',date:1,page:2,count:3,clips:[]}
  const original=new TextEncoder().encode('%PDF-example').buffer
  const input={root,id:book.id,revision:book.revision,language:'zh-CN'}
  await saveBook(root,{root,book,previous:null,data:original})
  const destination=join(root,'fake-trash')
  const trash=(path:string)=>rename(path,destination)
  assert.equal(await trashBook(root,input,async (title,zh)=>{assert.ok(zh);assert.equal(title,book.title);return false},trash),false)
  await assert.rejects(trashBook(root,input,async()=>true,async()=>{throw Error('unavailable')}),/unavailable/)
  assert.deepEqual(await readBook(root,{root,...book}),Buffer.from(original))
  const newest={...book,revision:randomUUID(),page:3}
  await assert.rejects(trashBook(root,input,async()=>{
    await saveBook(root,{root,previous:book.revision,book:newest})
    return true
  },trash),/changed/)
  assert.equal(await trashBook(root,{...input,revision:newest.revision},async()=>true,trash),true)
  assert.equal((await listBooks(root,root)).books.length,0)
  for (const name of [book.id+'.pdf',book.id+'.book.json']) await rename(join(destination,name),join(root,'Books',name))
  assert.deepEqual((await listBooks(root,root)).books,[newest])
  assert.deepEqual(await readBook(root,{root,...book}),Buffer.from(original))
})
