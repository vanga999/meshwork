import type { ShortcutSnapshot, shortcutWrite } from './shortcuts.ts'
import type { Target, TargetWrite } from './targets.ts'
import type { Board, BoardInfo, BoardTarget, BoardWrite } from './boards.ts'
import { parseItem, type Action } from './planner.ts'
import { z } from 'zod'

export const maxNoteBytes = 1024 * 1024
export const noteTarget = z.object({
  root: z.string().min(1),
  path: z.string().min(1).max(1024),
  revision: z.string().length(64),
})
export const tagName = z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_ -]*$/u)
export const noteTags = z.array(tagName).transform(tags=>[...new Set(tags)])
export const noteName = z.string().max(1024).regex(/^[^\r\n\0]*$/)
export const noteWrite = noteTarget.extend({
  revision: noteTarget.shape.revision.nullable(),
  body: z.string().max(maxNoteBytes),
  tags: noteTags.optional(),
  title: noteName.optional(),
})
export type NoteWrite = z.infer<typeof noteWrite>
export type Note = { path: string; revision: string; body: string; title?: string; tags?: string[]; modified: number }
export type Library = { shortcuts?: ShortcutSnapshot; shortcutsUnavailable?:boolean; targets?: Target[]; root: string; folders: string[]; notes: Note[]; standalone?: Note[]; boards: BoardInfo[]; skipped: string[] }
export function isStandalone(path:string) {
  return /(?:^|\/)[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.mwtask$/.test(path)
}

// The filename survives folder moves and edits to the visible title or Markdown.
export function taskDocumentId(path:string) {
  return /(?:^|\/)task-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.md$/.exec(path)?.[1]
}

export function taskDocument(library:Library,id:string) {
  const matches=library.notes.filter(n=>taskDocumentId(n.path)===id)
  if (matches.length>1) throw new Error('Multiple documents are linked to this task.')
  return matches[0]
}

export function documentTask(library:Library,path:string) {
  const id=taskDocumentId(path)
  if (!id) return
  const sources=library.standalone?.filter(n=>n.path.split('/').at(-1)===id+'.mwtask')
  if (sources?.length!==1) return
  const [task]=actions(sources[0].body)
  if (task?.schedule?.id===id) return {task,source:{root:library.root,path:sources[0].path,id,text:task.text}}
}

export function plannerSources(library?:Library) {
  return library ? [...library.notes,...library.standalone ?? []] : []
}

export function withSavedSource(library:Library,saved:Note):Library {
  const key=isStandalone(saved.path) ? 'standalone' : 'notes'
  return {...library,[key]:[saved,...(library[key] ?? []).filter(n=>n.path!==saved.path)]}
}

export interface LibraryApi {
  loadBoard(input: BoardTarget): Promise<Board>
  saveNoteImage(input:{root:string;bytes:ArrayBuffer}):Promise<string>
  readNoteImage(input:{root:string;path:string}):Promise<string>
  trashBoard(input: BoardTarget & BoardInfo & { language: string }): Promise<boolean>
  saveBoard(input: BoardWrite): Promise<Board>
  boardPreview(input: BoardTarget): Promise<string>
  saveTarget(input:TargetWrite): Promise<Target>
  saveShortcuts(input:z.infer<typeof shortcutWrite>):Promise<ShortcutSnapshot>
  loadLibrary(): Promise<Library>
  useCloudLibrary(): Promise<Library>
  changeLibrary(input:LibraryChange): Promise<Library>
  chooseLibrary(): Promise<Library | null>
  exportNotePdf(input: z.infer<typeof noteTarget> & {png?:string}): Promise<void>
  trashNote(input: z.infer<typeof noteTarget>): Promise<boolean>
  saveNote(input: NoteWrite): Promise<Note>
}

export function actions(body: string): Action[] {
  let fence = ''
  return body.split('\n').flatMap((line, index) => {
    const code = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (code) {
      if (!fence) fence = code
      else if (code.startsWith(fence) && line.trim() === code) fence = ''
      return []
    }
    const match = !fence && /^(\s*[-*+] \[)([ xX])\]\s+(.+)/.exec(line)
    if (!match) return []
    const item = parseItem(match[3])
    return item.text ? [{ index, done: match[2] !== ' ', ...item, offset: match[1].length }] : []
  })
}

export function toggleAction(body: string, item: ReturnType<typeof actions>[number]) {
  const lines = body.split('\n')
  const line = lines[item.index]
  lines[item.index] = line.slice(0, item.offset) + (item.done ? ' ' : 'x') + line.slice(item.offset + 1)
  return lines.join('\n')
}

// Calendar note filenames retain the occurrence key across moves and title edits.
export function isCalendarNote(path:string) {
  return /(?:^|\/)[a-f0-9]{32}\.md$/.test(path)
}

export function calendarTitle(body:string) {
  return /^# ([^\r\n]*)/.exec(body)?.[1] ?? ''
}

export function setCalendarTitle(body:string, title:string) {
  const heading = '# '+title.replace(/[\r\n]+/g,' ')
  return body.startsWith('# ') ? heading+body.slice(2+calendarTitle(body).length) : heading+'\n\n'+body
}

export function noteFolder(path:string) {
  return /^Meetings\/[a-f0-9]{32}\.md$/.test(path) ? 'Calendar/' : path.slice(0,path.lastIndexOf('/')+1)
}

type NoteContent = Pick<Note,'path'|'body'|'title'>

const inboxCapture = /^Inbox\/(\d{4}-\d{2}-\d{2} [^/]+) ([a-f0-9]{8})\.md$/

export function recentNotes(notes:readonly Note[],limit=5) {
  return notes.filter(note=>{
    // Legacy quick captures were stored as untitled, single-action Markdown files.
    if (note.title!==undefined || note.tags?.length) return true
    const match=inboxCapture.exec(note.path)
    if (!match) return true
    const body=note.body.trim()
    return body.includes('\n') || !actions(body)[0]?.schedule?.id.startsWith(match[2])
  }).sort((a,b)=>b.modified-a.modified).slice(0,limit)
}

export function noteTitle({path,body,title:custom}:NoteContent, debugMode=false) {
  if (isCalendarNote(path)) return calendarTitle(body).trim() || 'Untitled'
  if (custom!==undefined) return custom.trim() || 'Untitled'
  const title=path.slice(path.lastIndexOf('/')+1,-3)
  const capture=!debugMode && inboxCapture.exec(path)
  if (capture && actions(body).some(item=>item.schedule?.id.startsWith(capture[2]))) return capture[1]
  return title
}

export function editableTitle(note:NoteContent) {
  return isCalendarNote(note.path) ? calendarTitle(note.body) : note.title ?? noteTitle(note)
}

export function noteBody(note:NoteContent) {
  // Older notes started with an automatically inserted filename heading.
  const heading=/^# ([^\r\n]*)(?:\r?\n(?:\r?\n)?|$)/.exec(note.body)
  if (!heading) return note.body
  if (isCalendarNote(note.path) || (note.title===undefined && heading[1]===noteTitle(note)))
    return note.body.slice(heading[0].length)
  return note.body
}

export function noteEdit(note:NoteContent,title:string,body:string) {
  if (!isCalendarNote(note.path)) {
    if (note.path.startsWith('Inbox/') && note.title===undefined && title===noteTitle(note)) return {body}
    return {title,body}
  }
  const newline=note.body.includes('\r\n')?'\r\n':'\n'
  return {body:'# '+title+newline+newline+body}
}

export function noteLabel(note:NoteContent, debugMode=false) {
  if (!debugMode && isStandalone(note.path)) return actions(note.body)[0]?.text ?? note.path
  if (!debugMode && note.title!==undefined) return noteFolder(note.path)+noteTitle(note)+'.md'
  if (isCalendarNote(note.path)) return noteFolder(note.path)+noteTitle(note)
  if (!debugMode && note.path.startsWith('Inbox/') && note.path.endsWith('.md'))
    return noteFolder(note.path)+noteTitle(note)+'.md'
  return note.path
}

export function sidebarFolders(folders:string[], debugMode=false) {
  return debugMode ? folders : folders.filter(folder=>folder!=='Inbox/')
}

export const libraryChange = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('renameTag'),root:z.string(),from:tagName,to:tagName,
    notes:z.array(noteTarget.pick({path:true,revision:true})).max(2000),
    boards:z.array(z.object({path:z.string(),modified:z.number()})).max(2000).default([]),
  }).refine(input=>input.notes.length+input.boards.length>0),
  z.object({kind:z.literal('create'),root:z.string(),path:z.string().max(1024)}),
  z.object({kind:z.literal('rename'),root:z.string(),path:z.string().max(1024),name:z.string().max(255)}),
  z.object({kind:z.literal('remove'),root:z.string(),path:z.string().max(1024)}),
  noteTarget.extend({kind:z.literal('promote')}),
  noteTarget.extend({kind:z.literal('renameBoard'),name:z.string().trim().min(1).max(244).regex(/^[^/]+$/)}),
  noteTarget.extend({kind:z.literal('move'),folder:z.string().max(1024)}),
])
export type LibraryChange = z.infer<typeof libraryChange>

export function isAssetFolder(path:string) {
  return path.split('/').includes('assets')
}

export function libraryFolders(library?:Library) {
  const folders = new Set<string>()
  function include(path:string) {
    let prefix = ''
    for (const part of path.split('/').filter(Boolean)) {
      if (part==='assets') break
      prefix += part+'/'
      folders.add(prefix)
    }
  }
  const legacyOnly = library?.notes.some(n => n.path.startsWith('Meetings/') && noteFolder(n.path) === 'Calendar/')
  library?.folders.forEach(f => {
    if (f !== 'Meetings' || !legacyOnly) include(f)
  })
  library?.notes.forEach(n => include(noteFolder(n.path)))
  library?.boards.forEach(b => include(b.path.slice(0,b.path.lastIndexOf('/')+1)))
  return [...folders].sort((a,b) => a.localeCompare(b))
}
