import type { EditorState } from '@codemirror/state'
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import { markdownLanguage } from '@codemirror/lang-markdown'

export type Section = { label:string; depth:number; from:number; anchor:number }

export function noteOutline(state:EditorState) {
  // The editor may only have parsed the viewport in a long note.
  const tree=syntaxTreeAvailable(state) ? syntaxTree(state) : markdownLanguage.parser.parse(state.doc.toString())
  const sections:Section[]=[]
  const levels:number[]=[]
  for (let node=tree.topNode.firstChild; node; node=node.nextSibling) {
    const heading=/^(ATX|Setext)Heading([1-6])$/.exec(node.name)
    if (!heading) continue
    const level=Number(heading[2])
    const {from}=node
    let start=from
    let label=''
    node.toTree().iterate({enter(child){
      if (!/^(HeaderMark|EmphasisMark|StrikethroughMark|CodeMark|LinkMark|LinkTitle|URL|HTMLTag)$/.test(child.name)) return
      label+=state.sliceDoc(start,from+child.from)
      start=from+child.to
      return false
    }})
    label=(label+state.sliceDoc(start,node.to)).trim().replace(/\s+/g,' ')
    if (!label) continue
    while (levels.length && levels[levels.length-1]>=level) levels.pop()
    const anchor=heading[1]==='ATX' ? node.firstChild!.to+1 : node.from
    sections.push({label,depth:levels.length,from,anchor})
    levels.push(level)
  }
  return sections
}
