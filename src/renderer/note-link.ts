import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { chatWebUrl } from '../shared/chat.ts'

export function noteUrl(value:string) {
  const raw=value.startsWith('<') && value.endsWith('>') ? value.slice(1,-1) : value
  if (/^meshwork:\/\/read\/[a-f0-9-]{36}\/\d{1,7}$/.test(raw)) return raw
  return chatWebUrl(raw.replace(/\\([()])/g,'$1'))
}

export function linkMarkdown(label:string,address:string) {
  const url=chatWebUrl(address.trim())
  if (!url || /[\r\n]/.test(label)) return
  const text=(label.trim() || address.trim()).replace(/[\\[\]]/g,'\\$&')
  // Parentheses in the destination must not close the Markdown link.
  return '['+text+']('+url.replace(/[()]/g,'\\$&')+')'
}

export function linkAt(state:EditorState,pos:number) {
  let node=syntaxTree(state).resolveInner(pos,1)
  while (node.parent && node.name!=='Link' && node.name!=='Autolink') node=node.parent
  if (!['Link','Autolink'].includes(node.name)) return
  const marks=node.getChildren('LinkMark')
  // A URL in the visible label is also a URL node. Only follow the destination.
  const url=node.getChildren('URL').find(part=>node.name==='Autolink' || part.from>=marks[1]?.to)
  if (!url) return
  const href=noteUrl(state.sliceDoc(url.from,url.to))
  if (!href || marks.length<2) return
  const label=state.sliceDoc(marks[0].to,marks[1].from).replace(/\\([\\[\]])/g,'$1')
  return {from:node.from,to:node.to,href,label}
}
