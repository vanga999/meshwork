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

async function readNote(root: string, path: string): Promise<Note> {
  const target = join(root, path)
  await directory(dirname(target))
  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > maxNoteBytes) throw new Error('Expected Markdown up to 1 MiB.')
    const bytes = await file.readFile()
    const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    if (body.includes('\0') || bytes.length !== stat.size) throw new Error('Unreadable note. Refresh the library.')
    return { path, body, modified: stat.mtimeMs, revision: hash(body) }
  } finally { await file.close() }
}

export async function scanLibrary(root: string): Promise<Library> {
  const notes: Note[] = []
  const skipped: string[] = []
  let remaining = 32 * maxNoteBytes
  async function walk(folder: string) {
    const base = join(root, folder)
    await directory(base)
    for (const entry of await readdir(base, { withFileTypes: true })) {
      const path = folder ? folder + '/' + entry.name : entry.name
      if (/^\..+\.md\.icloud$/i.test(entry.name)) skipped.push(path)
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      try {
        if (entry.isDirectory() && entry.name !== 'node_modules') await walk(path)
        if (entry.isFile() && /\.md$/i.test(path)) {
          if (remaining <= 0 || notes.length >= 2000) { skipped.push(path); continue }
          const note = await readNote(root, path)
          notes.push(note)
          remaining -= Buffer.byteLength(note.body)
        }
      } catch { skipped.push(path) }
    }
  }
  await walk('')
  return { root, notes: notes.sort((a,b) => b.modified - a.modified), skipped }
}

function noteParts(root: string, input: { root: string; path: string }) {
  const { path } = input
  const parts = path.split('/')
  if (input.root !== root || !/\.md$/i.test(path) || parts.some(part =>
    !part.trim() || part.startsWith('.') || /[\\:\x00-\x1f]/.test(part) || part.trim() !== part)) {
    throw new Error('Use a relative Markdown path in the current library.')
  }
  return parts
}

export async function trashNote(root: string, raw: unknown, confirm: (note: Note) => Promise<boolean>, trash: (path: string) => Promise<void>) {
  const input = noteTarget.parse(raw)
  noteParts(root, input)
  const current = async () => {
    const note = await readNote(root, input.path)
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
  const { path, body, revision } = input
  const parts = noteParts(root, input)
  if (Buffer.byteLength(body) > maxNoteBytes || body.includes('\0')) throw new Error('Use UTF-8 text up to 1 MiB.')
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
    if (pending) throw new Error('Download this note from iCloud before editing.')
    await writeFile(target, body, { flag: 'wx', mode: 0o600, flush: true }).catch(error => {
      if (error.code === 'EEXIST') throw new Error('A note already exists at this path.')
      throw error
    })
    return { path, revision: hash(body), body, modified: Date.now() }
  }
  const tmp = join(parent, '.' + randomUUID() + '.tmp')
  try {
    await writeFile(tmp, body, { flag: 'wx', mode: 0o600, flush: true })
    const current = await readNote(root, path)
    if (current.revision !== revision) throw new Error('File changed outside Meshwork. Save a copy or reload the file.')
    await rename(tmp, target)
    return { path, revision: hash(body), body, modified: Date.now() }
  } finally { await unlink(tmp).catch(() => {}) }
}
