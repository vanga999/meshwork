import { imageAsset } from '../shared/note-image.ts'
import { colorCode, fenceLanguage, languageId, languageName, languages } from './note-code.ts'
import { actions } from '../shared/library.ts'
import { parseItem } from '../shared/planner.ts'
import { syntaxTree } from '@codemirror/language'
import { linkAt } from './note-link.ts'
import { noteSpan } from './note-paste.ts'
import { Decoration, EditorView, ViewPlugin, WidgetType, type ViewUpdate } from '@codemirror/view'
import type { Range } from '@codemirror/state'
import { embeddedPath, linkedBoard, type BoardInfo } from '../shared/boards.ts'

export type DrawingContext = {
  tr(text:string):string
  root:string
  path:string
  boards:BoardInfo[]
  open(path:string):void
  previewImage(source:string):void
}

class ImageWidget extends WidgetType {
  context:DrawingContext
  path:string
  constructor(context:DrawingContext,path:string) {
    super()
    this.context=context
    this.path=path
  }
  eq(other:ImageWidget) { return this.path===other.path && this.context.root===other.context.root }
  toDOM(view:EditorView) {
    const {root,tr,previewImage}=this.context
    const button=document.createElement('button')
    button.type='button'
    button.className='note-image'
    button.disabled=true
    const image=document.createElement('img')
    image.alt=tr('Image unavailable')
    button.append(image)
    image.onload=()=>{
      if (!button.isConnected) return
      button.disabled=false
      button.title=image.alt=tr('Enlarge image')
      button.onclick=()=>previewImage(image.src)
      view.requestMeasure()
    }
    void window.meshwork.readNoteImage({root,path:this.path}).then(data=>{
      if (button.isConnected) image.src='data:image/png;base64,'+data
    }).catch(()=>{})
    return button
  }
}

class DrawingWidget extends WidgetType {
  context:DrawingContext
  board:BoardInfo
  constructor(context:DrawingContext, board:BoardInfo) {
    super()
    this.context=context
    this.board=board
  }
  eq(other:DrawingWidget) {
    return this.board.path===other.board.path && this.board.modified===other.board.modified
  }
  toDOM(view:EditorView) {
    const button = document.createElement('button')
    button.className='drawing-preview'
    button.title=this.board.path
    button.textContent=this.context.tr('Edit drawing')
    button.onclick=()=>this.context.open(this.board.path)
    const path=this.board.path
    if (embeddedPath.test(path)) void window.meshwork.boardPreview({root:this.context.root,path})
      .then(data=>{
        if (!data || !button.isConnected) return
        const image=document.createElement('img')
        image.alt=this.context.tr('Drawing')
        image.onload=()=>view.requestMeasure()
        image.src='data:image/png;base64,'+data
        button.prepend(image)
      }).catch(()=>{})
    return button
  }
}

// Keep IME composition out of the marker when typing into an empty list item.
class Bullet extends WidgetType {
  shape:number
  constructor(depth:number) { super(); this.shape=depth%3 }
  eq(other:Bullet) { return this.shape===other.shape }
  toDOM() {
    const marker=document.createElement('span')
    marker.className=['note-bullet','note-bullet note-bullet-ring','note-bullet note-bullet-square'][this.shape]
    marker.setAttribute('aria-hidden','true')
    return marker
  }
  ignoreEvent() { return false }
}

class Checkbox extends WidgetType {
  checked:boolean
  label:string
  constructor(checked:boolean,label:string) { super(); this.checked=checked; this.label=label }
  eq(other:Checkbox) { return other.checked===this.checked }
  toDOM(view:EditorView) {
    const input=document.createElement('input')
    input.type='checkbox'
    input.checked=this.checked
    input.setAttribute('aria-label',this.label)
    input.onchange=()=>{
      if (view.state.readOnly) { input.checked=this.checked; return }
      const from=view.posAtDOM(input)+1
      view.dispatch({changes:{from,to:from+1,insert:input.checked?'x':' '}})
    }
    return input
  }
}

class LanguagePicker extends WidgetType {
  id:string
  detected:string
  tr:DrawingContext['tr']
  constructor(id:string,detected:string,tr:DrawingContext['tr']) {
    super()
    this.id=id
    this.detected=detected
    this.tr=tr
  }
  eq(other:LanguagePicker) { return this.id===other.id && this.detected===other.detected }
  toDOM(view:EditorView) {
    const select=document.createElement('select')
    select.className='note-language'
    select.setAttribute('aria-label',this.tr('Code language'))
    select.add(new Option(this.detected ? this.tr('Auto-detect')+' · '+languageName(this.detected) : this.tr('Auto-detect'),''))
    if (this.id && !languages.includes(this.id)) select.add(new Option(this.id,this.id))
    for (const id of languages) select.add(new Option(this.tr(languageName(id)),id))
    select.value=this.id
    select.onchange=()=>{
      const from=view.posAtDOM(select)
      const row=view.state.doc.lineAt(from)
      const info=fenceLanguage(view.state.sliceDoc(from,row.to))
      if (!info || view.state.readOnly) { select.value=this.id; return }
      view.dispatch({changes:{from:from+info.from,to:from+info.to,insert:select.value},userEvent:'input.language'})
      view.focus()
    }
    return select
  }
}

// Cache only visible blocks, so caret moves do not rerun language detection.
type Colors=Map<string,ReturnType<typeof colorCode>>
type OpenSchedule=(view:EditorView,position:number)=>void
type FormatContext = {tr:DrawingContext['tr']; drawing?:DrawingContext; schedule?:OpenSchedule}

class ScheduleButton extends WidgetType {
  label:string
  summary:string
  open:OpenSchedule
  constructor(label:string,summary:string,open:OpenSchedule) {
    super()
    this.label=label
    this.summary=summary
    this.open=open
  }
  eq(other:ScheduleButton) {
    return this.summary===other.summary && this.label===other.label && this.open===other.open
  }
  toDOM(view:EditorView) {
    const button=document.createElement('button')
    button.type='button'
    button.className='note-schedule'+(this.summary ? ' scheduled' : '')
    button.title=this.label
    button.setAttribute('aria-label',this.label)
    button.setAttribute('aria-haspopup','dialog')
    button.textContent=this.summary
    button.onmousedown=event=>event.preventDefault()
    button.onclick=()=>this.open(view,view.posAtDOM(button))
    return button
  }
}

export function noteDecorations(view:Pick<EditorView,'state'|'viewport'|'hasFocus'>, context:FormatContext, previous:Colors=new Map()) {
  const colors:Colors=new Map()
  const {state,viewport}=view
  const {doc}=state
  const ranges:Range<Decoration>[]=[]
  const atomic:Range<Decoration>[]=[]
  const hide=(from:number,to:number,widget?:WidgetType)=>{
    if (to<=from) return
    const range=Decoration.replace({widget}).range(from,to)
    ranges.push(range)
    atomic.push(range)
  }
  const style=(from:number,to:number,name:string)=>{
    if (to>from) ranges.push(Decoration.mark({class:'note-'+name}).range(from,to))
  }
  const line=(at:number,name:string)=>ranges.push(Decoration.line({class:'note-'+name}).range(doc.lineAt(at).from))
  let span:{from:number;to:number;style:string}|undefined
  syntaxTree(state).iterate({from:viewport.from,to:viewport.to,enter(ref){
    const {name,from,to,node}=ref
    const row=doc.lineAt(from)
    const raw=()=>state.sliceDoc(from,to)
    if (name.startsWith('ATXHeading')) {
      const mark=node.firstChild!
      // Markdown accepts bare hashes as an empty heading. Keep them editable until the separator.
      if (!/[ \t]/.test(row.text.charAt(mark.to-row.from))) return false
      line(from,'h'+name.at(-1))
      hide(from,mark.to+1)
    } else if (name==='ListMark') {
      if (node.nextSibling?.name==='Task') hide(from,node.nextSibling.from)
      else if (to-from===1) {
        let depth=0
        for (let ancestor=node.parent?.parent?.parent;ancestor;ancestor=ancestor.parent) {
          if (ancestor.name==='ListItem') depth++
        }
        // Keep the Markdown whitespace editable while aligning wrapped text with the first word.
        if (!row.text.slice(0,from-row.from).trim()) {
          ranges.push(Decoration.line({class:'note-list-line',attributes:{style:'--note-depth:'+depth}}).range(row.from))
          if (from>row.from) style(row.from,from,'list-indent')
        }
        const end=to+Number(/^[ \t]/.test(row.text.slice(to-row.from)))
        hide(from,end,new Bullet(depth))
      }
      else style(from,to,'number')
    } else if (name==='TaskMarker') {
      const checked=raw()!=='[ ]'
      hide(from,to,new Checkbox(checked,context.tr('Complete action item')))
      if (checked) style(to,row.to,'done')
      if (context.schedule && !state.readOnly) {
        const item=actions(row.text)[0]
        if (!item) return
        const {plan,time,due,tags}=item.schedule ?? {}
        const summary=[plan && [plan,time].filter(Boolean).join(' '),due && context.tr('Due')+' '+due,
          ...tags?.map(tag=>'#'+tag) ?? []].filter(Boolean).join(' · ')
        const label=[context.tr('Schedule'),item.text,summary].filter(Boolean).join(' · ')
        const widget=new ScheduleButton(label,summary,context.schedule)
        const end=item.schedule ? row.from+row.text.lastIndexOf(' <!--mw:') : row.to
        ranges.push(Decoration.widget({widget,side:1}).range(end))
      }
    } else if (name==='QuoteMark') {
      line(from,'quote')
      hide(from,to)
    } else if (name==='FencedCode' || name==='CodeBlock') {
      const last=doc.lineAt(Math.min(to,viewport.to)).number
      for (let i=doc.lineAt(Math.max(from,viewport.from)).number;i<=last;i++) line(doc.line(i).from,'code')
      if (name==='FencedCode') {
        const [opening,closing]=node.getChildren('CodeMark')
        const info=fenceLanguage(state.sliceDoc(opening.from,row.to))
        if (!info) return false
        const start=Math.min(row.to+1,doc.length)
        const end=closing ? doc.lineAt(closing.from).from : to
        const source=state.sliceDoc(start,Math.max(start,Math.min(end,start+65536)))
        const key=info.id+'\n'+source
        const result=previous.get(key) ?? colorCode(source,info.id)
        colors.set(key,result)
        line(opening.from,'code-head')
        hide(opening.from,opening.from+info.to,new LanguagePicker(languageId(info.id),result.detected,context.tr))
        for (const token of result.tokens) {
          ranges.push(Decoration.mark({class:token.kind}).range(start+token.from,start+token.to))
        }
        if (closing) {
          line(closing.from,'fence')
          hide(closing.from,closing.to)
        }
      }
      return false
    } else if (name==='HTMLTag') {
      const tag=raw()
      const css=noteSpan(tag)
      if (css) span={from,to,style:css}
      else if (tag==='</span>') {
        if (span && span.from>=row.from && span.to<from) {
          hide(span.from,span.to)
          ranges.push(Decoration.mark({attributes:{style:span.style}}).range(span.to,from))
          hide(from,to)
        }
        span=undefined
      } else if (/^<span\b/i.test(tag)) span=undefined
    } else if (name==='HorizontalRule') {
      line(from,'rule')
      hide(from,to)
    } else if (name==='Comment' && raw().startsWith('<!--mw:') && to<=row.to && parseItem(row.text).schedule) {
      hide(from,to)
    } else if (['StrongEmphasis','Emphasis','InlineCode','Strikethrough'].includes(name)) {
      style(from,to,name)
      for (const mark of [node.firstChild,node.lastChild]) if (mark) hide(mark.from,mark.to)
    } else if ((name==='Link' || name==='Autolink' || name==='Image') && to<=row.to) {
      const url=node.getChildren('URL').at(-1)
      const {drawing}=context
      const asset=name==='Image' && url && drawing && imageAsset(drawing.path,state.sliceDoc(url.from,url.to))
      if (asset && drawing) {
        hide(from,to,new ImageWidget(drawing,asset))
        return false
      }
      const board=url && drawing && linkedBoard(drawing.path,state.sliceDoc(url.from,url.to),drawing.boards)
      if (board && drawing) {
        hide(from,to,new DrawingWidget(drawing,board))
        return false
      }
      const href=name!=='Image' && linkAt(state,from)?.href
      if (href) {
        const [open,close]=node.getChildren('LinkMark')
        if (close && open.to<close.from) {
          hide(from,open.to)
          hide(close.from,to)
          for (const escape of node.getChildren('Escape')) {
            if (escape.from<close.from) hide(escape.from,escape.from+1)
          }
          ranges.push(Decoration.mark({class:'note-link',attributes:{
            role:'link','data-link-from':String(from),'aria-description':href,
          }}).range(open.to,close.from))
        }
      } else if (url && !(view.hasFocus && state.selection.main.head>=from && state.selection.main.head<=to)) {
        style(from,to,'link')
        hide(from,node.firstChild!.to)
        hide(node.getChildren('LinkMark')[1].from,to)
      }
    } else if (name==='TableHeader' || name==='TableRow') {
      line(from,name)
    } else if (name==='TableDelimiter') {
      if (to-from>1) line(from,'fence')
      hide(from,to)
    } else if (name==='TableCell') style(from,to,'cell')
  }})
  const cursor=state.selection.main
  if (view.hasFocus && cursor.empty && doc.length && !doc.lineAt(cursor.head).length &&
      !syntaxTree(state).resolveInner(cursor.head).type.is('FencedCode')) ranges.push(Decoration.line({class:'note-empty',attributes:{'data-hint':context.tr('Type / to insert a block')}}).range(cursor.head))
  return {colors,all:Decoration.set(ranges,true),atomic:Decoration.set(atomic,true)}
}

export function noteFormat(context:FormatContext) {
  return ViewPlugin.fromClass(class {
    decorations
    constructor(view:EditorView) { this.decorations=noteDecorations(view,context) }
    update(update:ViewUpdate) {
      if (update.startState.readOnly!==update.state.readOnly || update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged ||
          syntaxTree(update.startState)!==syntaxTree(update.state)) this.decorations=noteDecorations(update.view,context,this.decorations.colors)
    }
  },{
    decorations:value=>value.decorations.all,
    provide:plugin=>EditorView.atomicRanges.of(view=>view.plugin(plugin)?.decorations.atomic ?? Decoration.none),
  })
}
