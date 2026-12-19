import { z } from 'zod'
import { noteTags } from './library.ts'

export const maxBoardBytes = 32 * 1024 * 1024
export const boardTarget = z.object({ root: z.string().min(1), path: z.string().min(1).max(1024) })
export const boardWrite = boardTarget.extend({
  body: z.string().max(maxBoardBytes),
  revision: z.string().length(64).nullable(),
  tags: noteTags.optional(),
  preview: z.string().max(12 * 1024 * 1024).optional(),
})
export type BoardInfo = { path: string; modified: number; tags?: string[] }
export type Board = BoardInfo & { body: string; revision: string; previewError?: string }
export type BoardTarget = z.infer<typeof boardTarget>
export type BoardWrite = z.infer<typeof boardWrite>
export const emptyBoard = JSON.stringify({type:'excalidraw', version:2, elements:[], appState:{}, files:{}})
export const embeddedPath = /^(?:.*\/)?assets\/[0-9a-f-]{36}\.excalidraw$/

// Store a small first-line JSON property so listing drawings never parses the scene.
export const tagPrefix = '{"meshworkTags":'
export const tagHeaderLimit = 64 * 1024
export function boardTags(body:string):string[] | undefined {
  if (!body.startsWith(tagPrefix)) return
  const end = body.indexOf(',\n',tagPrefix.length)
  if (end < 0 || end > tagHeaderLimit) return
  try { return noteTags.parse(JSON.parse(body.slice(tagPrefix.length,end))) }
  catch { return }
}

export function withBoardTags(body:string,tags:string[]) {
  if (!tags.length && !boardTags(body)) return body
  const header = tags.length ? tagPrefix+JSON.stringify(tags)+',\n' : '{'
  if (new TextEncoder().encode(header).length>tagHeaderLimit) throw new Error('Too many drawing tags.')
  const offset = boardTags(body) ? body.indexOf(',\n')+2 : body.indexOf('{')+1
  return header+body.slice(offset)
}

export function nextBoardPath(base: string, boards: BoardInfo[]) {
  const used = new Set(boards.map(board => board.path.toLowerCase()))
  let path = base + '.excalidraw'
  for (let n = 2; used.has(path.toLowerCase()); n++) path = base + ' ' + n + '.excalidraw'
  return path
}

export function checkBoard(body: string) {
  const scene = JSON.parse(body)
  if (scene?.type !== 'excalidraw' || !Array.isArray(scene.elements) || scene.version !== 2 ||
    scene.elements.some((element: unknown) => !element || typeof element !== 'object' || !('type' in element) || !('id' in element)))
    throw new Error('Expected a version 2 Excalidraw drawing.')
}

export function boardLink(path: string) {
  const href = path.split('/').map(part => encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/')
  return '\n\n[![Drawing](' + href + '.png)](' + href + ')\n\n'
}

export function linkedBoard(note: string, href: string, boards: BoardInfo[]) {
  try {
    const path = note.slice(0,note.lastIndexOf('/')+1) + decodeURIComponent(href)
    const direct = boards.find(board => board.path === path)
    // Meshwork embeds have UUID names. A moved note can still open its original drawing.
    if (direct || !/^assets\/[0-9a-f-]{36}\.excalidraw$/.test(href)) return direct
    const matches = boards.filter(board => board.path === href || board.path.endsWith('/'+href))
    return matches.length === 1 ? matches[0] : undefined
  } catch { return undefined }
}
