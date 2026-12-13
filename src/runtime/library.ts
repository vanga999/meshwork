import { boardTarget, boardWrite, checkBoard, embeddedPath, maxBoardBytes, type Board, type BoardInfo } from '../shared/boards.ts'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { maxNoteBytes, noteTarget, noteWrite, type Library, type Note } from '../shared/library.ts'

const hash = (body: string) => createHash('sha256').update(body).digest('hex')

async function directory(path: string) {
  if (!isAbsolute(path) || await realpath(path) !== path || !(await lstat(path)).isDirectory()) {
    throw new Error('Library folder changed. Choose the folder again.')
  }
}

async function readDocument(root: string, path: string, limit = maxNoteBytes): Promise<Note> {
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

export async function scanLibrary(root: string): Promise<Library> {
  const boards: BoardInfo[] = []
  const notes: Note[] = []
  const skipped: string[] = []
  let remaining = 32 * maxNoteBytes
  async function walk(folder: string) {
    const base = join(root, folder)
    await directory(base)
    for (const entry of await readdir(base, { withFileTypes: true })) {
      const path = folder ? folder + '/' + entry.name : entry.name
      if (/^\..+\.(md|excalidraw)\.icloud$/i.test(entry.name)) skipped.push(path)
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      try {
        if (entry.isDirectory() && entry.name !== 'node_modules') await walk(path)
        if (entry.isFile() && /\.excalidraw$/i.test(path)) {
          const stat = await lstat(join(root,path))
          if (stat.size > maxBoardBytes || boards.length >= 2000) skipped.push(path)
          else boards.push({ path, modified: stat.mtimeMs })
        }
        if (entry.isFile() && /\.md$/i.test(path)) {
          if (remaining <= 0 || notes.length >= 2000) { skipped.push(path); continue }
          const note = await readDocument(root, path)
          notes.push(note)
          remaining -= Buffer.byteLength(note.body)
        }
      } catch { skipped.push(path) }
    }
  }
  await walk('')
  return { root, boards: boards.sort((a,b) => b.modified - a.modified), notes: notes.sort((a,b) => b.modified - a.modified), skipped }
}

function documentParts(root: string, input: { root: string; path: string }, board = false) {
  const { path } = input
  const parts = path.split('/')
  if (input.root !== root || !(board ? /\.excalidraw$/i : /\.md$/i).test(path) || parts.some(part =>
    !part.trim() || part.startsWith('.') || /[\\:\x00-\x1f]/.test(part) || part.trim() !== part)) {
    throw new Error('Use a relative document path in the current library.')
  }
  return parts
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

export async function writeNote(root: string, raw: unknown): Promise<Note> {
  const input = noteWrite.parse(raw)
  if (Buffer.byteLength(input.body) > maxNoteBytes || input.body.includes('\0')) throw new Error('Use UTF-8 text up to 1 MiB.')
  return writeDocument(root,input,false)
}

async function writeDocument(root: string, input: {root:string; path:string; body:string; revision:string|null}, board: boolean) {
  const { path, body, revision } = input
  const parts = documentParts(root, input, board)
  await directory(root)
  let parent = root
  for (const part of parts.slice(0, -1)) {
    parent = join(parent, part)
    if (!revision) await mkdir(parent).catch(error => { if (error.code !== 'EEXIST') throw error })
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
    return { path, revision: hash(body), body, modified: Date.now() }
  }
  const tmp = join(parent, '.' + randomUUID() + '.tmp')
  try {
    await writeFile(tmp, body, { flag: 'wx', mode: 0o600, flush: true })
    const current = await readDocument(root, path, board ? maxBoardBytes : maxNoteBytes)
    if (current.revision !== revision) throw new Error('File changed outside Meshwork. Save a copy or reload the file.')
    await rename(tmp, target)
    return { path, revision: hash(body), body, modified: Date.now() }
  } finally { await unlink(tmp).catch(() => {}) }
}

export async function loadBoard(root: string, raw: unknown) {
  const input = boardTarget.parse(raw)
  documentParts(root,input,true)
  const board = await readDocument(root,input.path,maxBoardBytes)
  checkBoard(board.body)
  return board
}

// Only generated attachments own a sidecar. Never replace an unrelated PNG.
const marker = Buffer.from('Meshwork drawing preview v1')
const png = Buffer.from('89504e470d0a1a0a','hex')
async function readPreview(path: string) {
  await directory(dirname(path))
  const file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 10 * 1024 * 1024) throw new Error('Invalid preview file.')
    const bytes = await file.readFile()
    if (!bytes.subarray(-marker.length).equals(marker)) throw new Error('Preview path already in use.')
    return bytes.subarray(0,-marker.length)
  } finally { await file.close() }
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
  if (!input.preview) return writeDocument(root,input,true)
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
