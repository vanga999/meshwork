import { indentLess, insertTab } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import { countColumn, type StateCommand } from '@codemirror/state'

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

// Move a list item together with its continuation lines and nested items.
export function listIndent(reverse:boolean):StateCommand {
  return ({state,dispatch})=>{
    if (state.readOnly || state.selection.ranges.length!==1) return false
    const {doc,tabSize}=state
    const {from,to}=state.selection.main
    const first=doc.lineAt(from)
    const last=doc.lineAt(Math.max(from,to-1))
    const prefix=first.text.match(/^[ \t]*/)![0]
    const mark=syntaxTree(state).resolve(first.from+prefix.length,1)
    const item=mark.parent
    if (mark.name!=='ListMark' || item?.name!=='ListItem') return false

    const reference=reverse?item.parent?.parent:item.prevSibling
    if (reference?.name!=='ListItem') return false
    const row=doc.lineAt(reference.from)
    const before=row.text.slice(0,reference.from-row.from)
    if (before.trim()) return false
    const marker=row.text.slice(before.length).match(/^(?:[-+*]|\d+[.)])[ \t]*/)?.[0]
    if (!marker) return false
    const column=countColumn(prefix,tabSize)
    const destination=countColumn(reverse?before:before+marker,tabSize)
    const delta=destination-column
    if (reverse?delta>=0:delta<=0) return false

    let end=item
    while (doc.lineAt(end.to).number<last.number) {
      const next=end.nextSibling
      if (next?.name!=='ListItem') return false
      end=next
    }
    const changes=[]
    const bottom=doc.lineAt(end.to).number
    for (let n=first.number;n<=bottom;n++) {
      const line=doc.line(n)
      if (!line.text.trim()) continue
      const whitespace=line.text.match(/^[ \t]*/)![0]
      const width=countColumn(whitespace,tabSize)+delta
      changes.push({from:line.from,to:line.from+whitespace.length,insert:' '.repeat(Math.max(0,width))})
    }
    // An empty bullet can arrive without its separator after Backspace or paste.
    const empty=from===to && mark.to===first.to && mark.to===from
    if (empty) changes.push({from:mark.to,to:mark.to,insert:' '})
    const changeSet=state.changes(changes)
    dispatch(state.update({
      changes:changeSet,
      selection:empty?{anchor:changeSet.mapPos(from,1)}:undefined,
      scrollIntoView:true,userEvent:reverse?'delete.dedent':'input.indent'
    }))
    return true
  }
}
