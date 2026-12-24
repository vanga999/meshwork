import { shortcutFile, shortcuts, shortcutWrite } from '../shared/shortcuts.ts'
import { z } from 'zod'
import { imagePath, maxImageBytes, relocateImages } from '../shared/note-image.ts'
import { readTargets, moveTargetLinks } from './targets.ts'
import { boardTags, tagHeaderLimit, tagPrefix, withBoardTags, boardTarget, boardWrite, checkBoard, embeddedPath, maxBoardBytes, type Board, type BoardInfo } from '../shared/boards.ts'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { actions, taskDocument, isStandalone, libraryChange, maxNoteBytes, noteName, noteTags, noteTarget, noteWrite, type Library, type LibraryChange, type Note } from '../shared/library.ts'

const hash = (body: string) => createHash('sha256').update(body).digest('hex')

export async function directory(path: string) {
  if (!isAbsolute(path) || await realpath(path) !== path || !(await lstat(path)).isDirectory()) {
    throw new Error('Library folder changed. Choose the folder again.')
  }
}

export async function readDocument(root: string, path: string, limit = maxNoteBytes): Promise<Note> {
  const target = join(root, path)
  await directory(dirname(target))
  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > limit) throw new Error('Expected a file up to ' + limit / 1024 / 1024 + ' MiB.')
    const bytes = await file.readFile()
    const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    if (body.includes('\0') || bytes.length !== stat.size) throw new Error('Unreadable document. Refresh the library.')
    return { path, body, modified: stat.mtimeMs, revision: hash(body) }
  } finally { await file.close() }
}

async function readShortcuts(root:string) {
  const pending = await lstat(join(root,'.'+shortcutFile+'.icloud')).catch(e=>{
    if (e.code!=='ENOENT') throw e
  })
  if (pending) throw new Error('Download the shortcuts file first.')
  const file = await readDocument(root,shortcutFile).catch(e=>{
    if (e.code!=='ENOENT') throw e
  })
  if (file) return {revision:file.revision,data:shortcuts.parse(JSON.parse(file.body))}
}

export async function saveShortcuts(root:string,raw:unknown) {
  const {root:expected,revision,data}=shortcutWrite.parse(raw)
  if (root!==expected) throw new Error('Library changed.')
  const body=JSON.stringify(data)+'\n'
  if (Buffer.byteLength(body)>maxNoteBytes) throw new Error('Shortcut file too large.')
  await directory(root)
  const temp=join(root,'.'+randomUUID()+'.tmp')
  const target=join(root,shortcutFile)
  try {
    if (revision) await writeFile(temp,body,{flag:'wx',mode:0o600,flush:true})
    if (((await readShortcuts(root))?.revision ?? null)!==revision) throw new Error('Shortcuts changed. Refresh and retry.')
    if (revision) await rename(temp,target)
    else await writeFile(target,body,{flag:'wx',mode:0o600,flush:true})
    return {data,revision:hash(body)}
  } finally { if (revision) await unlink(temp).catch(()=>{}) }
}

async function indexBoardTags(path:string) {
  const file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const buf = Buffer.allocUnsafe(tagHeaderLimit)
    let offset=0
    while (offset<buf.length) {
      const {bytesRead}=await file.read(buf,offset,Math.min(1024,buf.length-offset),offset)
      if (!bytesRead) break
      offset+=bytesRead
      if (offset>=tagPrefix.length && buf.toString('utf8',0,tagPrefix.length)!==tagPrefix) return
      if (buf.subarray(offset-bytesRead,offset).includes(10)) break
    }
    return boardTags(buf.toString('utf8',0,offset))
  } finally { await file.close() }
}

export async function scanLibrary(root: string): Promise<Library> {
  const folders:string[] = []
  const boards: BoardInfo[] = []
  const notes: Note[] = []
  const standalone: Note[] = []
  const skipped: string[] = []
  let remaining = 32 * maxNoteBytes
  async function walk(folder: string) {
    const base = join(root, folder)
    await directory(base)
    for (const entry of await readdir(base, { withFileTypes: true })) {
      const path = folder ? folder + '/' + entry.name : entry.name
      if (/^\..+\.(md|excalidraw|mwtask)\.icloud$/i.test(entry.name)) skipped.push(path)
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      try {
        if (entry.isDirectory() && entry.name !== 'node_modules') { await walk(path); folders.push(path) }
        if (entry.isFile() && /\.excalidraw$/i.test(path)) {
          const stat = await lstat(join(root,path))
          if (stat.size > maxBoardBytes || boards.length >= 2000) skipped.push(path)
          else {
            const tags = embeddedPath.test(path) ? undefined : await indexBoardTags(join(root,path))
            boards.push({path,modified:stat.mtimeMs,...(tags?.length ? {tags} : {})})
          }
        }
        if (entry.isFile() && (/\.md$/i.test(path) || isStandalone(path))) {
          const collection=isStandalone(path) ? standalone : notes
          if (remaining <= 0 || collection.length >= 2000) { skipped.push(path); continue }
          const note = await readDocument(root, path)
          collection.push(unpackNote(note))
          remaining -= Buffer.byteLength(note.body)
        }
      } catch { skipped.push(path) }
    }
  }
  await walk('')
  const shared:Pick<Library,'shortcuts'|'shortcutsUnavailable'>={}
  try { shared.shortcuts=await readShortcuts(root) }
  catch { shared.shortcutsUnavailable=true }
  return { root, ...shared, standalone:standalone.sort((a,b)=>b.modified-a.modified), targets:await readTargets(root,skipped), folders:folders.sort(), boards: boards.sort((a,b) => b.modified - a.modified), notes: notes.sort((a,b) => b.modified - a.modified), skipped }
}

function libraryParts(root: string, input: { root: string; path: string }) {
  const { path } = input
  const parts = path.split('/')
  if (input.root !== root || parts.some(part =>
    !part.trim() || part === 'node_modules' || part.startsWith('.') || /[\\:\x00-\x1f]/.test(part) || part.trim() !== part)) {
    throw new Error('Use a relative document path in the current library.')
  }
  return parts
}

function documentParts(root: string, input: { root: string; path: string }, board = false) {
  if (board ? !/\.excalidraw$/i.test(input.path) : !/\.md$/i.test(input.path) && !isStandalone(input.path)) throw new Error('Use a relative document path in the current library.')
  return libraryParts(root,input)
}

export function trashNoteDetails(root:string, note:Note, debugMode:boolean) {
  if (!debugMode) return {}
  const count = actions(note.body).length
  return {
    detail: [join(root, note.path), count ? `This also removes ${count} action item(s) from the planner. Task history will remain.` : '',
      'If this folder syncs through iCloud, the note will also be removed from your other devices.'].filter(Boolean).join('\n\n'),
  }
}

export async function trashNote(root: string, raw: unknown, confirm: (note: Note) => Promise<boolean>, trash: (path: string) => Promise<void>) {
  const input = noteTarget.parse(raw)
  documentParts(root, input)
  const current = async () => {
    const note = await readDocument(root, input.path)
    if (note.revision !== input.revision) throw new Error('Note changed on disk. Refresh and review it before deleting.')
    return note
  }
  if (!await confirm(await current())) return false
  // A cloud update can arrive while the confirmation dialog is open.
  await current()
  await trash(join(root, input.path))
  return true
}

// Keep revisions and size checks over the complete file, but expose only Markdown to editors.
function unpackNote(note:Note):Note {
  const footer=/\r?\n<!--meshwork-tags: (\[[^\r\n]*\])-->(?:\r?\n)?$/.exec(note.body)
  if (footer) {
    try {
      const tags=noteTags.parse(JSON.parse(footer[1]))
      note={...note,body:note.body.slice(0,footer.index),tags}
    } catch { return note }
  }
  const title=/\r?\n<!--meshwork-title: ("[^\r\n]*")-->(?:\r?\n)?$/.exec(note.body)
  if (!title) return note
  try {
    return {...note,body:note.body.slice(0,title.index),title:noteName.parse(JSON.parse(title[1]))}
  } catch { return note }
}

function prepareNote(raw:unknown) {
  const input = noteWrite.parse(raw)
  const newline=input.body.includes('\r\n') ? '\r\n' : '\n'
  if (input.title!==undefined) {
    const data=JSON.stringify(input.title).replaceAll('-','\\u002d').replaceAll('<','\\u003c')
    input.body+=newline+'<!--meshwork-title: '+data+'-->'+newline
  }
  if (input.tags?.length) {
    const data=JSON.stringify(input.tags).replaceAll('--','\\u002d\\u002d')
    input.body+=newline+'<!--meshwork-tags: '+data+'-->'+newline
  }
  if (Buffer.byteLength(input.body) > maxNoteBytes || input.body.includes('\0')) throw new Error('Use UTF-8 text up to 1 MiB.')
  return input
}

export async function writeNote(root: string, raw: unknown): Promise<Note> {
  return unpackNote(await writeDocument(root,prepareNote(raw),false))
}

async function writeDocument(root: string, input: {root:string; path:string; body:string; revision:string|null}, board: boolean) {
  const { path, body, revision } = input
  const parts = documentParts(root, input, board)
  await directory(root)
  let parent = root
  for (const part of parts.slice(0, -1)) {
    parent = join(parent, part)
    if (!revision) await ensureFolder(parent)
    await directory(parent)
  }
  const target = join(root, path)
  if (!revision) {
    const placeholder = join(parent, '.' + parts.at(-1) + '.icloud')
    const pending = await lstat(placeholder).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (pending) throw new Error('Download this document from iCloud before editing.')
    await writeFile(target, body, { flag: 'wx', mode: 0o600, flush: true }).catch(error => {
      if (error.code === 'EEXIST') throw new Error('A document already exists at this path.')
      throw error
    })
    return { path, revision: hash(body), body, modified: board ? (await lstat(target)).mtimeMs : Date.now() }
  }
  const tmp = join(parent, '.' + randomUUID() + '.tmp')
  try {
    await writeFile(tmp, body, { flag: 'wx', mode: 0o600, flush: true })
    const current = await readDocument(root, path, board ? maxBoardBytes : maxNoteBytes)
    if (current.revision !== revision) throw new Error('File changed outside Meshwork. Save a copy or reload the file.')
    await rename(tmp, target)
    return { path, revision: hash(body), body, modified: board ? (await lstat(target)).mtimeMs : Date.now() }
  } finally { await unlink(tmp).catch(() => {}) }
}

const boardRemoval = boardTarget.extend({ modified: z.number(), language: z.string() })

export async function trashBoard(root: string, raw: unknown, confirm: (path: string, language: string) => Promise<boolean>, trash: (path: string) => Promise<void>) {
  const input = boardRemoval.parse(raw)
  documentParts(root,input,true)
  if (embeddedPath.test(input.path.toLowerCase())) throw new Error('Cannot delete an embedded drawing.')
  const current = () => readDocument(root,input.path,maxBoardBytes)
  const original = await current()
  const changed = new Error('Drawing changed on disk. Refresh and review it before deleting.')
  if (original.modified !== input.modified) throw changed
  if (!await confirm(input.path,input.language)) return false
  const latest = await current()
  if (latest.revision !== original.revision || latest.modified !== original.modified) throw changed
  await trash(join(root,input.path))
  return true
}

export async function loadBoard(root: string, raw: unknown) {
  const input = boardTarget.parse(raw)
  documentParts(root,input,true)
  const board = await readDocument(root,input.path,maxBoardBytes)
  checkBoard(board.body)
  if (!embeddedPath.test(board.path)) board.tags = boardTags(board.body)
  return board
}

// Only generated attachments own a sidecar. Never replace an unrelated PNG.
const marker = Buffer.from('Meshwork drawing preview v1')
const png = Buffer.from('89504e470d0a1a0a','hex')
function validateImage(bytes:Buffer) {
  if (bytes.length>maxImageBytes || !bytes.subarray(0,8).equals(png)) throw new Error('Invalid PNG attachment.')
}

export async function saveNoteImage(root:string,raw:unknown) {
  const input=z.object({root:z.literal(root),bytes:z.instanceof(ArrayBuffer)}).parse(raw)
  const bytes=Buffer.from(input.bytes)
  validateImage(bytes)
  await directory(root)
  const folder=join(root,'assets')
  await ensureFolder(folder)
  await directory(folder)
  const path='assets/image-'+randomUUID()+'.png'
  await writeFile(join(root,path),bytes,{flag:'wx',mode:0o600,flush:true})
  return path
}

export async function readNoteImage(root:string,raw:unknown) {
  const {path}=z.object({root:z.literal(root),path:z.string().regex(imagePath)}).parse(raw)
  const bytes=await readAttachment(join(root,path),maxImageBytes)
  validateImage(bytes)
  return bytes.toString('base64')
}

async function readAttachment(path:string,limit:number) {
  await directory(dirname(path))
  const file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > limit) throw new Error('Invalid preview file.')
    return await file.readFile()
  } finally { await file.close() }
}

async function readPreview(path:string) {
  const bytes=await readAttachment(path,10*1024*1024)
  if (!bytes.subarray(-marker.length).equals(marker)) throw new Error('Preview path already in use.')
  return bytes.subarray(0,-marker.length)
}

export async function boardPreview(root: string, raw: unknown) {
  const input = boardTarget.parse(raw)
  documentParts(root,input,true)
  if (!embeddedPath.test(input.path)) throw new Error('Expected a drawing attachment.')
  try {
    return (await readPreview(join(root,input.path+'.png'))).toString('base64')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

export async function saveBoard(root: string, raw: unknown): Promise<Board> {
  const input = boardWrite.parse(raw)
  if (Buffer.byteLength(input.body) > maxBoardBytes) throw new Error('Drawing exceeds 32 MiB.')
  checkBoard(input.body)
  if (input.tags !== undefined && !embeddedPath.test(input.path)) {
    input.body=withBoardTags(input.body,input.tags)
    if (Buffer.byteLength(input.body) > maxBoardBytes) throw new Error('Drawing exceeds 32 MiB.')
  }
  if (!input.preview) {
    const saved:Board=await writeDocument(root,input,true)
    if (!embeddedPath.test(input.path)) saved.tags=boardTags(saved.body)
    return saved
  }
  documentParts(root,input,true)
  const bytes = Buffer.from(input.preview,'base64')
  if (!embeddedPath.test(input.path) || !bytes.subarray(0,8).equals(png)) throw new Error('Invalid drawing preview.')
  const target = join(root,input.path+'.png')
  const tmp = join(dirname(target),'.'+randomUUID()+'.tmp')
  const saved = await writeDocument(root,input,true)
  try {
    await directory(dirname(target))
    await readPreview(target).catch(error => { if (error.code !== 'ENOENT') throw error })
    await writeFile(tmp,Buffer.concat([bytes,marker]),{flag:'wx',mode:0o600})
    await rename(tmp,target)
    return saved
  } catch {
    return { ...saved, previewError: 'Drawing saved. Could not update the PNG preview.' }
  } finally { await unlink(tmp).catch(() => {}) }
}

export async function cloudLibrary(home:string) {
  const drive = await realpath(join(home,'Library/Mobile Documents/com~apple~CloudDocs'))
  await directory(drive)
  const root = join(drive,'Meshwork')
  await mkdir(root,{recursive:true})
  await directory(root)
  return root
}

export async function defaultLibrary(local:string, home?:string) {
  await mkdir(local,{recursive:true})
  const root = await realpath(local)
  if (!home || (await readdir(root)).some(name => name !== '.DS_Store')) return root
  try { return await cloudLibrary(home) }
  catch { return root }
}

async function ensureFolder(path:string,exclusive = false) {
  await checkFolderName(dirname(path),basename(path))
  await mkdir(path).catch(error => {
    if (error.code !== 'EEXIST') throw error
    if (exclusive) throw new Error('A folder or file with this name already exists.')
  })
}

async function checkFolderName(parent:string,name:string,source?:string) {
  const placeholder = '.'+name+'.icloud'
  for (const entry of source ? [placeholder,name] : [placeholder]) {
    const found = await lstat(join(parent,entry),{bigint:true}).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!found) continue
    // A case-insensitive volume can resolve the new spelling to the source itself.
    if (source && entry === name && basename(source) !== name && found.isDirectory()) {
      const original = await lstat(source,{bigint:true})
      if (found.dev === original.dev && found.ino === original.ino) continue
    }
    throw new Error('That name is already in use. Choose another name.')
  }
}

async function renameTag(root:string,input:Extract<LibraryChange,{kind:'renameTag'}>) {
  if (root!==input.root) throw new Error('The document library changed. Refresh and try again.')
  const library=await scanLibrary(root)
  if (library.skipped.some(path=>/\.(md|excalidraw)(?:\.icloud)?$/i.test(path))) {
    throw new Error('Some documents are unavailable. Download or resolve them before renaming tags.')
  }
  if ([...library.notes,...library.boards].some(n=>n.tags?.includes(input.to))) throw new Error('A tag with this name already exists.')
  const affected=library.notes.filter(n=>n.tags?.includes(input.from))
  const expected=new Map(input.notes.map(n=>[n.path,n.revision]))
  if (affected.length!==expected.size || affected.some(n=>expected.get(n.path)!==n.revision)) {
    throw new Error('Tagged notes changed on disk. Refresh before renaming.')
  }

  const boards=library.boards.filter(b=>b.tags?.includes(input.from))
  const expectedBoards=new Map(input.boards.map(b=>[b.path,b.modified]))
  if (boards.length!==expectedBoards.size || boards.some(b=>expectedBoards.get(b.path)!==b.modified)) {
    throw new Error('Tagged drawings changed on disk. Refresh before renaming.')
  }

  // Preflight all files before writing. Roll back only revisions we still own.
  const changes=affected.map(note=>{
    documentParts(root,{root,path:note.path})
    const tags=note.tags!.map(tag=>tag===input.from ? input.to : tag)
    return {note,update:prepareNote({...note,root,tags})}
  })
  const writtenBoards:{path:string;revision:string;tags:string[]}[]=[]
  const written:Note[]=[]
  try {
    for (const {note,update} of changes) {
      const saved=await writeDocument(root,update,false)
      written.push({...note,revision:saved.revision})
    }
    // Only hold one full drawing in memory, even for a library-wide rename.
    for (const info of boards) {
      const board=await loadBoard(root,{root,path:info.path})
      if (board.modified!==info.modified || !board.tags?.includes(input.from)) throw new Error('Tagged drawings changed on disk. Refresh before renaming.')
      const tags=board.tags.map(t=>t===input.from ? input.to : t)
      const saved=await saveBoard(root,{root,...board,tags})
      writtenBoards.push({path:board.path,revision:saved.revision,tags:board.tags})
    }
  } catch (error) {
    let incomplete=false
    for (const original of writtenBoards) {
      try {
        const board=await loadBoard(root,{root,path:original.path})
        await saveBoard(root,{root,body:board.body,...original})
      } catch { incomplete=true }
    }
    for (const note of written) {
      try { await writeNote(root,{root,...note}) }
      catch { incomplete=true }
    }
    if (incomplete) throw new Error('Some tags could not be restored. Refresh and check both tag names.')
    throw error
  }
  return scanLibrary(root)
}

export async function changeLibrary(root:string, raw:unknown):Promise<Library> {
  const input = libraryChange.parse(raw)
  await directory(root)
  if (input.kind==='renameTag') return renameTag(root,input)
  let failed:string[] = []
  if (input.kind === 'move' || input.kind === 'renameBoard' || input.kind === 'promote') {
    const board = input.kind === 'renameBoard' || input.kind === 'move' && /\.excalidraw$/i.test(input.path)
    const filename = documentParts(root,input,board).at(-1)!
    if (board && embeddedPath.test(input.path.toLowerCase())) throw new Error('Cannot move an embedded drawing.')
    if (isStandalone(input.path)!==(input.kind==='promote')) throw new Error('Invalid task source.')
    const current = async () => {
      const note = board ? await loadBoard(root,input) : await readDocument(root,input.path)
      if (note.revision !== input.revision) throw new Error(board ? 'Drawing changed on disk. Refresh before moving.' : 'Note changed on disk. Refresh before moving.')
      return note
    }
    const note = await current()
    if (input.kind==='promote') {
      const items=actions(note.body)
      const id=items[0]?.schedule?.id
      if (items.length!==1 || !id || filename!==id+'.mwtask') throw new Error('Invalid task source.')
      const library=await scanLibrary(root)
      if (taskDocument(library,id)) return library
      const name='task-'+id+'.md'
      if (library.skipped.some(p=>p.endsWith(name) || p.endsWith(name+'.icloud'))) {
        throw new Error('Download this document from iCloud before editing.')
      }
      await current()
      await writeNote(root,{root,path:'Inbox/'+name,body:'',title:items[0].text.slice(0,1024),tags:items[0].schedule?.tags,revision:null})
      return scanLibrary(root)
    }
    const path = input.kind === 'renameBoard'
      ? input.path.slice(0,-filename.length) + input.name + '.excalidraw'
      : input.folder ? input.folder+'/'+filename : filename
    if (path === input.path) throw new Error('Choose a different folder.')
    // Exclusive creation works across iCloud file providers. Keep both if the source changes.
    if (board) {
      if (embeddedPath.test(path.toLowerCase())) throw new Error('Cannot move a drawing into an attachment path.')
      await saveBoard(root,{root,path,body:note.body,revision:null})
    } else await writeNote(root,{root,path,body:relocateImages(note.body,note.path,path),revision:null})
    try {
      await current()
      await unlink(join(root,input.path))
    } catch {
      throw new Error('The new copy was saved but the original could not be removed. Refresh and review both files.')
    }
    failed = await moveTargetLinks(root,input.path,path,false)
  } else {
    const parts = libraryParts(root,input)
    const target = join(root,input.path)
    if (input.kind === 'create') {
      let parent = root
      for (const [i,part] of parts.entries()) {
        const next = join(parent,part)
        await directory(parent)
        await ensureFolder(next,i === parts.length-1)
        parent = next
      }
      await directory(target)
    } else {
      await directory(target)
      if (input.kind === 'remove') {
        if ((await readdir(target)).length) throw new Error('Only empty folders can be deleted.')
        await rmdir(target)
      } else {
        if (input.name.includes('/')) throw new Error('Use a single folder name.')
        libraryParts(root,{root,path:input.name})
        await checkFolderName(dirname(target),input.name,target)
        await rename(target,join(dirname(target),input.name))
        failed = await moveTargetLinks(root,input.path,input.path.slice(0,input.path.lastIndexOf('/')+1)+input.name,true)
      }
    }
  }
  const library = await scanLibrary(root)
  if (failed.length) library.skipped.push("Check target links after move: "+failed.join(", "))
  return library
}
