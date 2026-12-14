import { syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'

// Only these canonical declarations may become live editor decorations.
const declaration = /^(?:(?:background-)?color:#[0-9a-f]{6}(?:[0-9a-f]{2})?|font-weight:bold|font-style:italic|text-decoration:(?:underline|line-through|underline line-through))$/
export function noteSpan(tag:string) {
  const value = /^<span style="([^"]+)">$/.exec(tag)?.[1]
  if (value && value.split(';').every(part=>declaration.test(part))) return value
}

type Format = { color?:string; background?:string; bold?:boolean; italic?:boolean; underline?:boolean; strike?:boolean }
type Run = { text:string; style:string }

function serialize(format:Format) {
  const {color,background,bold,italic,underline,strike}=format
  const decoration=[underline && 'underline',strike && 'line-through'].filter(Boolean).join(' ')
  return [color && 'color:'+color, background && 'background-color:'+background,
    bold && 'font-weight:bold',italic && 'font-style:italic',decoration && 'text-decoration:'+decoration].filter(Boolean).join(';')
}

// Preserve the clipboard's own line breaks and spaces. If the
// two representations disagree, leave the original text paste untouched.
export function styledText(plain:string,runs:Run[]) {
  const text=plain.replace(/\r\n?/g,'\n')
  let offset=0, result='', active='', buffer=''
  function flush() {
    if (buffer) result+=active ? '<span style="'+active+'">'+buffer+'</span>' : buffer
    buffer=''
  }
  for (const run of runs) {
    for (const word of run.text.matchAll(/\S+/g)) {
      const start=offset
      while (offset<text.length && /\s/.test(text[offset])) offset++
      if (!text.startsWith(word[0],offset)) return
      const gap=text.slice(start,offset)
      if (active!==run.style || gap.includes('\n')) {
        const background=active.split(';').find(part=>part.startsWith('background-color:'))
        const shared=background && run.style.split(';').includes(background) && !gap.includes('\n')
        if (shared) buffer+=gap
        flush()
        if (!shared) result+=gap
        active=run.style
      } else buffer+=gap
      buffer+=word[0]
      offset+=word[0].length
    }
  }
  flush()
  if (!text.slice(offset).trim() && result!==text.slice(0,offset)) return result+text.slice(offset)
}

export function richPaste(html:string,plain:string) {
  // Template contents stay inert. Never mount clipboard elements or styles.
  const template=document.createElement('template')
  template.innerHTML=html
  const css=document.createElement('span').style
  const ctx=document.createElement('canvas').getContext('2d')
  if (!ctx) return
  function color(value:string) {
    if (!value || !/^(?:#|rgba?\(|hsla?\(|[a-z]+$)/i.test(value) || !CSS.supports('color',value)) return
    ctx!.fillStyle='transparent'
    ctx!.fillStyle=value
    const normalized=ctx!.fillStyle
    if (normalized.startsWith('#')) return normalized
    const parts=normalized.match(/[\d.]+/g)?.map(Number)
    if (parts?.length===4 && parts[3]>0) {
      parts[3]=Math.round(parts[3]*255)
      return '#'+parts.map(n=>n.toString(16).padStart(2,'0')).join('')
    }
  }
  const runs:Run[]=[]
  function visit(node:Node,parent:Format,depth:number) {
    if (node.nodeType===Node.TEXT_NODE) {
      runs.push({text:node.textContent ?? '',style:serialize(parent)})
      return
    }
    if (!(node instanceof Element) || depth>100 || node.matches('script,style,noscript,template,[hidden]')) return
    css.cssText=node.getAttribute('style') ?? ''
    if (css.display==='none' || css.visibility==='hidden') return
    const format={...parent}
    const fg=color(css.color || node.getAttribute('color') || '')
    const bg=color(css.backgroundColor || node.getAttribute('bgcolor') || '') ?? (node.matches('mark') ? '#ffff00' : undefined)
    if (fg) format.color=fg
    if (bg) {
      format.background=bg
      // A highlight can arrive without a foreground, even in dark mode.
      if (!format.color && bg.length===7) {
        const rgb=Number.parseInt(bg.slice(1),16)
        const brightness=(rgb>>16)*299 + ((rgb>>8)&255)*587 + (rgb&255)*114
        format.color=brightness>128000 ? '#191919' : '#ffffff'
      }
    }
    if (css.fontWeight) format.bold=css.fontWeight==='bold' || Number(css.fontWeight)>=600
    else if (node.matches('b,strong')) format.bold=true
    if (css.fontStyle) format.italic=css.fontStyle!=='normal'
    else if (node.matches('i,em')) format.italic=true
    if (node.matches('u') || css.textDecorationLine.includes('underline')) format.underline=true
    if (node.matches('s,strike,del') || css.textDecorationLine.includes('line-through')) format.strike=true
    for (const child of node.childNodes) visit(child,format,depth+1)
  }
  for (const child of template.content.childNodes) visit(child,{},0)
  return styledText(plain,runs)
}

export function pasteNote(event:ClipboardEvent,view:EditorView) {
  const {state}=view
  const data=event.clipboardData
  if (state.readOnly || !data?.types.includes('text/html')) return false
  for (const range of state.selection.ranges) {
    let node=syntaxTree(state).resolveInner(range.from,-1)
    while (node.parent) {
      if (['FencedCode','CodeBlock','InlineCode'].includes(node.name)) return false
      node=node.parent
    }
  }
  const text=richPaste(data.getData('text/html'),data.getData('text/plain'))
  if (!text) return false
  view.dispatch({...state.replaceSelection(text),userEvent:'input.paste',scrollIntoView:true})
  return true
}
