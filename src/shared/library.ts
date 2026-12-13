import type { Board, BoardInfo, BoardTarget, BoardWrite } from './boards.ts'
import { parseItem, type Action } from './planner.ts'
import { z } from 'zod'

export const maxNoteBytes = 1024 * 1024
export const noteTarget = z.object({
  root: z.string().min(1),
  path: z.string().min(1).max(1024),
  revision: z.string().length(64),
})
export const noteWrite = noteTarget.extend({
  revision: noteTarget.shape.revision.nullable(),
  body: z.string().max(maxNoteBytes),
})
export type NoteWrite = z.infer<typeof noteWrite>
export type Note = { path: string; revision: string; body: string; modified: number }
export type Library = { root: string; notes: Note[]; boards: BoardInfo[]; skipped: string[] }
export interface LibraryApi {
  loadBoard(input: BoardTarget): Promise<Board>
  saveBoard(input: BoardWrite): Promise<Board>
  boardPreview(input: BoardTarget): Promise<string>
  loadLibrary(): Promise<Library>
  chooseLibrary(): Promise<Library | null>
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
