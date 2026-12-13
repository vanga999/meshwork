import { indentLess, insertTab } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import type { StateCommand } from '@codemirror/state'

// Only capture Tab when every affected line belongs to the same code block.
export function codeIndent(reverse:boolean):StateCommand {
  return target=>{
    const {state}=target
    if (state.readOnly) return false
    const {from,to}=state.selection.main
    const first=state.doc.lineAt(from)
    const last=state.doc.lineAt(Math.max(from,to-1))
    let node=syntaxTree(state).resolveInner(from,1)
    while (node.name!=='FencedCode' && node.name!=='CodeBlock') {
      if (!node.parent) return false
      node=node.parent
    }
    if (last.to>node.to) return false
    if (node.name==='FencedCode') {
      const [open,close]=node.getChildren('CodeMark')
      if (first.from<=open.from || (close && last.to>=close.from)) return false
    }
    return (reverse ? indentLess : insertTab)(target)
  }
}
