import { constants } from 'node:fs'
import { lstat,mkdir,rmdir,open,readdir,rename,unlink,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { bookSchema,type BookRecord } from '../shared/books.ts'
import { directory } from './library.ts'

const limit=200*1024*1024
const metaLimit=2*1024*1024
async function folder(root:string,expected:unknown,create=false) {
  if (root!==expected) throw Error('Library changed.')
  await directory(root)
  const dir=join(root,'Books')
  if (create) await mkdir(dir,{recursive:true})
  await directory(dir)
  return dir
}

async function read(dir:string,name:string,max:number) {
  const file=await open(join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const info=await file.stat()
    if (!info.isFile() || info.size>max) throw Error('Invalid book file.')
    const bytes=await file.readFile()
    if (bytes.length!==info.size) throw Error('File changed while reading.')
    return bytes
  } finally { await file.close() }
}
async function record(dir:string,id:string) {
  const book=bookSchema.parse(JSON.parse((await read(dir,id+'.book.json',metaLimit)).toString()))
  if (book.id!==id) throw Error('Book ID mismatch.')
  return book
}
export async function listBooks(root:string,expected:unknown) {
  const books:BookRecord[]=[],skipped:string[]=[]
  const dir=await folder(root,expected).catch(e=>{if (e.code!=='ENOENT') throw e})
  if (dir) for (const name of await readdir(dir)) {
    if (/\.book\.json\.icloud$/.test(name)) { skipped.push(name);continue }
    if (!name.endsWith('.book.json')) continue
    try {
      const id=z.uuid().parse(name.slice(0,-10))
      books.push(await record(dir,id))
    } catch {skipped.push(name)}
  }
  return {books,skipped}
}
const fileName=(b:Pick<BookRecord,'id'|'format'>)=>b.id+'.'+b.format.toLowerCase()
export async function readBook(root:string,raw:unknown) {
  const input=z.object({root:z.string(),id:z.uuid(),format:z.enum(['PDF','EPUB'])}).parse(raw)
  const dir=await folder(root,input.root)
  const book=await record(dir,input.id)
  if (input.format!==book.format) throw Error('Book changed.')
  return read(dir,fileName(book),limit)
}
export async function saveBook(root:string,raw:unknown) {
  const {root:expected,book,previous,data}=z.object({
    root:z.string(),book:bookSchema,previous:z.uuid().nullable(),data:z.instanceof(ArrayBuffer).optional()
  }).parse(raw)
  const dir=await folder(root,expected,!previous)
  const name=book.id+'.book.json'
  const target=join(dir,name)
  const json=JSON.stringify(book)+'\n'
  if (Buffer.byteLength(json)>metaLimit) throw Error('Book metadata exceeds 2 MB.')
  const options={flag:'wx',mode:0o600,flush:true}
  if (!previous) {
    if (!data || data.byteLength>limit) throw Error('Missing or oversized book.')
    const bytes=Buffer.from(data)
    if (!bytes.subarray(0,1024).includes(book.format==='PDF'?'%PDF-':'PK\x03\x04')) throw Error('Invalid book format.')
    for (const file of [name,fileName(book)]) {
      if (await lstat(join(dir,'.'+file+'.icloud')).catch(e=>{if(e.code!=='ENOENT') throw e})) throw Error('Download the book first.')
    }
    const path=join(dir,fileName(book))
    await writeFile(path,bytes,options)
    try {await writeFile(target,json,options)} catch(e) {await unlink(path);throw e}
    return
  }
  const tmp=join(dir,'.'+randomUUID()+'.tmp')
  await writeFile(tmp,json,options)
  try {
    const old=await record(dir,book.id)
    if (old.revision!==previous || old.format!==book.format || old.count!==book.count || book.revision===previous)
      throw Error('Reading progress changed. Refresh the bookshelf and retry.')
    await rename(tmp,target)
  } finally { await unlink(tmp).catch(()=>{}) }
}

// Stage the pair in a fresh directory so the provider receives one Trash operation.
export async function trashBook(root:string,raw:unknown,confirm:(title:string,zh:boolean)=>Promise<boolean>,trash:(path:string)=>Promise<void>) {
  const input=z.object({root:z.string(),id:z.uuid(),revision:z.uuid(),language:z.enum(['en','zh-CN'])}).parse(raw)
  const dir=await folder(root,input.root)
  const book=await record(dir,input.id)
  const changed='Book changed. Refresh the bookshelf and retry.'
  if (book.revision!==input.revision) throw Error(changed)
  const file=fileName(book)
  const info=await lstat(join(dir,file))
  if (!info.isFile()) throw Error(changed)
  if (!await confirm(book.title,input.language==='zh-CN')) return false
  await directory(dir)
  const latest=await record(dir,input.id)
  const check=await lstat(join(dir,file))
  if (latest.revision!==input.revision || latest.format!==book.format || !check.isFile() ||
      info.ino!==check.ino || info.mtimeMs!==check.mtimeMs || info.size!==check.size) throw Error(changed)
  const stage=join(dir,'Meshwork Book '+randomUUID())
  await mkdir(stage,{mode:0o700})
  const moved:string[]=[]
  try {
    for (const name of [book.id+'.book.json',file]) {
      await rename(join(dir,name),join(stage,name))
      moved.push(name)
    }
    if ((await record(stage,book.id)).revision!==input.revision) throw Error(changed)
    await trash(stage)
    return true
  } catch(e) {
    for (const name of moved.reverse()) {
      const target=join(dir,name)
      if (await lstat(target).catch(err=>{if(err.code!=='ENOENT') throw err}))
        throw Error('Restore the staged book manually from '+stage)
      await rename(join(stage,name),target)
    }
    await rmdir(stage)
    throw e
  }
}
