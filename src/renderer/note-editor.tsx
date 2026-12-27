import { useText } from './language.ts'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X, Braces, PencilRuler, Link, Table, Heading1, Heading2, Heading3, Heading4, List, ListOrdered, Minus, Quote, SquareCheck, Type } from 'lucide-react'
import { Annotation, Compartment, EditorState, Prec, Transaction } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { useNoteLinks } from './note-link-ui.tsx'
import { noteOutline, type Section } from './note-outline.ts'
import { codeIndent, listIndent } from './note-indent.ts'
import { indentUnit, syntaxTree } from '@codemirror/language'
import { formatBlock, slashQuery, type NoteCommand } from './note-commands.ts'
import { noteFormat, type DrawingContext } from './note-format.ts'
import { pasteNote, saveImages } from './note-paste.ts'

import { ScheduleDialog } from './schedule-dialog.tsx'
import { actions } from '../shared/library.ts'
import { reschedule, type Action } from '../shared/planner.ts'

const external=Annotation.define<boolean>()

// Keep undo history and cursor positions outside a title, drawing or task update.
function changedRange(before:string, after:string) {
  let from=0, to=before.length, end=after.length
  while (from<to && from<end && before[from]===after[from]) from++
  while (to>from && end>from && before[to-1]===after[end-1]) { to--; end-- }
  return {from,to,insert:after.slice(from,end)}
}

function group([id]:NoteCommand) {
  return id==='task' || id==='table' || id==='drawing' ? 'Common' : 'Basics'
}

const icons={drawing:PencilRuler,link:Link,table:Table,text:Type,h1:Heading1,h2:Heading2,h3:Heading3,h4:Heading4,ordered:ListOrdered,bullet:List,task:SquareCheck,quote:Quote,code:Braces,divider:Minus}
type Menu = { options:NoteCommand[], index:number, from:number, to:number }
type Props = {
  drawing?:Omit<DrawingContext,'tr'|'previewImage'>
  taskTags?():[string,number][]
  label?:string
  closeOutline?():void
  editor:RefObject<EditorView|null>
  body:string
  busy:boolean
  change(value:string):void
  save():void
  imageBusy?(busy:boolean):void
  insertDrawing?(range:{from:number;to:number}):void
}

function query(view:EditorView, drawings:boolean):Menu|undefined {
  const {state}=view
  const {head,empty}=state.selection.main
  if (!empty || state.readOnly || !view.hasFocus) return
  const row=state.doc.lineAt(head)
  const match=slashQuery(row.text.slice(0,head-row.from))
  if (!match) return
  let node=syntaxTree(state).resolveInner(head,-1)
  while (node) {
    if (['FencedCode','CodeBlock','InlineCode','Link','Image'].includes(node.name)) return
    if (!node.parent) break
    node=node.parent
  }
  const options=drawings?match.options:match.options.filter(([id])=>id!=='drawing')
  if (!options.length) return
  return {options,index:0,from:row.from+match.start,to:head}
}

function ImagePreview({source,close}:{source:string;close():void}) {
  const tr=useText()
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const element=dialog.current!
    element.showModal()
    return ()=>element.close()
  },[])
  return <dialog ref={dialog} className="note-image-preview" aria-label={tr('Image preview')}
    onCancel={close} onClick={close}>
    <img src={source} alt={tr('Image preview')}/>
    <button type="button" className="icon-button" aria-label={tr('Close')}><X size={20}/></button>
  </dialog>
}

export default function NoteEditor(props:Props) {
  const tr=useText()
  const links=useNoteLinks(props.editor)
  const host=useRef<HTMLDivElement>(null)
  const popup=useRef<HTMLDivElement>(null)
  const latest=useRef(props)
  const active=useRef<Menu|undefined>(undefined)
  const [previewImage,setPreviewImage]=useState<string>()
  const [imageError,setImageError]=useState('')
  const [menu,setMenu]=useState<Menu>()
  const [mode]=useState(()=>new Compartment())
  const [format]=useState(()=>new Compartment())
  const [editing,setEditing]=useState<{doc:EditorState['doc'];item:Action;counts:[string,number][]}>()
  function schedule(view:EditorView,position:number) {
    const {doc,readOnly}=view.state
    if (readOnly || !latest.current.taskTags) return
    const index=doc.lineAt(position).number-1
    const item=actions(doc.toString()).find(item=>item.index===index)
    if (item) setEditing({doc,item,counts:latest.current.taskTags()})
  }
  function formatting() {
    const drawing=props.drawing && {...props.drawing,tr,previewImage:setPreviewImage,open:(path:string)=>latest.current.drawing?.open(path)}
    return noteFormat({tr,drawing,schedule:props.taskTags ? schedule : undefined})
  }
  function show(next?:Menu) {
    active.current=next
    setMenu(next)
  }
  function choose(command:NoteCommand) {
    const view=latest.current.editor.current
    const match=active.current
    if (!view || !match || view.state.readOnly) return
    if (command[0]==='link') {
      show()
      links.insert(match.from,match.to)
      return
    }
    if (command[0]==='drawing') {
      show()
      latest.current.insertDrawing?.({from:match.from,to:match.to})
      return
    }
    const row=view.state.doc.lineAt(match.from)
    const {insert,cursor,select=0}=formatBlock(row.text,match.from-row.from,match.to-row.from,command,tr)
    show()
    view.dispatch({changes:{from:row.from,to:row.to,insert},selection:{anchor:row.from+cursor,head:row.from+cursor+select},scrollIntoView:true,userEvent:'input.complete'})
    view.focus()
  }

  useLayoutEffect(()=>{
    const initial=props.body.replaceAll('\r\n','\n')
    const view=new EditorView({
      parent:host.current!,
      doc:initial,
      selection:{anchor:/^# [^\n]*\n\n$/.test(initial) ? initial.length : initial.match(/^#{1,6} /)?.[0].length ?? 0},
      extensions:[
        EditorView.cspNonce.of('meshworkEditor'),
        EditorView.contentAttributes.of({'aria-label':props.label??tr('Note body'),'aria-multiline':'true'}),
        EditorView.lineWrapping, placeholder(tr('Type / to insert a block')),
        history(), markdown({base:markdownLanguage,pasteURLAsLink:false,completeHTMLTags:false}),
        mode.of([EditorState.readOnly.of(props.busy),EditorView.editable.of(!props.busy)]),
        format.of(formatting()),
        Prec.highest(EditorView.domEventHandlers({
          ...links.handlers,
          paste(event,view) {
            const {drawing,imageBusy,editor}=latest.current
            if (!drawing || !imageBusy) return pasteNote(event,view)
            return pasteNote(event,view,async files=>{
              const {state}=view
              imageBusy(true)
              setImageError('')
              try {
                const links=await saveImages(files,drawing.root,drawing.path)
                if (editor.current!==view) return
                if (state.doc!==view.state.doc) throw new Error()
                view.dispatch({...state.replaceSelection(links),userEvent:'input.paste',scrollIntoView:true})
              } catch (error) {
                setImageError(error instanceof RangeError ? tr('Images must be 20 MiB or smaller.') : tr('Could not paste the image.'))
              } finally {
                imageBusy(false)
                requestAnimationFrame(()=>{ if (editor.current===view) view.focus() })
              }
            })
          },
          blur(){show()},
          keydown(event,view){
            if (event.isComposing || view.composing || event.keyCode===229) return false
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='s') {
              latest.current.save()
              return true
            }
            const {from,to}=view.state.selection.main
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='k' && !view.state.readOnly &&
                from<to && view.state.doc.lineAt(from).to>=to) {
              event.stopPropagation()
              links.insert(from,to,view.state.sliceDoc(from,to))
              return true
            }
            const current=active.current
            if (!current) return false
            const {options,index}=current
            if (event.key==='Escape') show()
            else if (event.key==='Enter' || event.key==='Tab') choose(options[index])
            else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
              show({...current,index:(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length})
            } else return false
            return true
          }
        })),
        indentUnit.of('\t'),
        keymap.of([
          {key:'Tab',run:codeIndent(false),shift:codeIndent(true)},
          {key:'Tab',run:listIndent(false),shift:listIndent(true)},
          ...defaultKeymap,...historyKeymap
        ]),
        EditorView.updateListener.of(update=>{
          if (update.docChanged) links.dismiss()
          if (update.docChanged && update.transactions.some(t=>t.isUserEvent('input') || t.isUserEvent('delete'))) {
            show(query(update.view,!!latest.current.insertDrawing))
          } else if (update.selectionSet || update.docChanged) show()
          if (update.docChanged && !update.transactions.some(t=>t.annotation(external))) {
            const separator=latest.current.body.includes('\r\n') ? '\r\n' : '\n'
            const value=update.state.doc.sliceString(0,undefined,separator)
            if (value!==latest.current.body) latest.current.change(value)
          }
        }),
      ]
    })
    props.editor.current=view
    return ()=>{ props.editor.current=null; view.destroy() }
  },[])

  useLayoutEffect(()=>{
    const view=props.editor.current!
    const previous=latest.current
    latest.current=props
    const effects=[]
    if (view.state.readOnly!==props.busy) {
      effects.push(mode.reconfigure([EditorState.readOnly.of(props.busy),EditorView.editable.of(!props.busy)]))
    }
    if (previous.drawing?.boards!==props.drawing?.boards) {
      effects.push(format.reconfigure([formatting()]))
    }
    const before=previous.body!==props.body ? view.state.doc.toString() : undefined
    const after=before!==undefined ? props.body.replaceAll('\r\n','\n') : undefined
    if (before!==undefined && after!==undefined && before!==after) {
      view.dispatch({effects,changes:changedRange(before,after),annotations:[external.of(true),Transaction.addToHistory.of(false)]})
    } else if (effects.length) view.dispatch({effects})
    if (props.busy && active.current) show()
  },[props])

  useLayoutEffect(()=>{
    if (!menu) return
    const element=popup.current!
    const view=props.editor.current!
    function position() {
      const rect=view.coordsAtPos(menu!.from)
      const bounds=view.scrollDOM.getBoundingClientRect()
      if (!rect || rect.bottom<bounds.top || rect.top>bounds.bottom) return show()
      const caret=view.coordsAtPos(menu!.to)
      if (caret) {
        element.style.setProperty('--hint-x',caret.right+2+'px')
        element.style.setProperty('--hint-y',(caret.top+caret.bottom)/2+'px')
      }
      const above=rect.top-12, below=innerHeight-rect.bottom-12
      element.style.maxHeight=Math.min(384,Math.max(above,below))+'px'
      element.style.left=Math.max(8,Math.min(rect.left,innerWidth-element.offsetWidth-8))+'px'
      element.style.top=(below<element.offsetHeight && above>below ? rect.top-element.offsetHeight-5 : rect.bottom+5)+'px'
    }
    position()
    element.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
    window.addEventListener('resize',position)
    window.addEventListener('scroll',position,true)
    return ()=>{
      window.removeEventListener('resize',position)
      window.removeEventListener('scroll',position,true)
    }
  },[menu])

  return <>
  {links.ui}
  {editing && <ScheduleDialog item={editing.item} counts={editing.counts} close={()=>setEditing(undefined)}
    save={async (data,title)=>{
      const view=props.editor.current
      if (!view || view.state.readOnly || view.state.doc!==editing.doc) {
        throw new Error(tr('The document changed. Reopen the task and try again.'))
      }
      const before=editing.doc.toString()
      const after=reschedule(before,editing.item,data,title)
      if (after!==before) view.dispatch({changes:changedRange(before,after),userEvent:'input.schedule'})
    }}/>}
  {previewImage && <ImagePreview source={previewImage} close={()=>setPreviewImage(undefined)}/>}
  <div className="note-editor" ref={host}>
    {imageError && <button type="button" className="docs-warning" onClick={()=>setImageError('')}>{imageError} ×</button>}
    {menu && createPortal(<div className="note-menu" ref={popup} role="listbox" aria-label={tr('Block commands')} onMouseDown={e=>e.preventDefault()}>
      {menu.to===menu.from+1 && props.editor.current?.state.doc.lineAt(menu.to).to===menu.to && <span className="note-search-hint">{tr('Type to search')}</span>}
      {menu.options.map((command,i)=>{
        const [id,label]=command
        const Icon=icons[id]
        return <Fragment key={id}>
          {(!i || group(menu.options[i-1])!==group(command)) && <div>{tr(group(command))}</div>}
          <button type="button" data-command={id} role="option" aria-selected={menu.index===i} tabIndex={-1}
            onMouseMove={()=>{ if (menu.index!==i) show({...menu,index:i}) }} onClick={()=>choose(command)}>
            <Icon size={19}/>{tr(label)}
          </button>
        </Fragment>
      })}
    </div>,host.current?.closest('dialog')??document.body)}
  </div>
  {props.closeOutline && <Outline editor={props.editor} body={props.body} close={props.closeOutline}/>}
  </>
}

function Outline({editor,body,close}:Pick<Props,'editor'|'body'> & {close():void}) {
  const tr=useText()
  const [sections,setSections]=useState<Section[]>([])
  const [active,setActive]=useState<number>()
  useEffect(()=>{
    const view=editor.current!
    const entries=noteOutline(view.state)
    setSections(entries)
    const scroller=view.scrollDOM
    function track() {
      const top=view.lineBlockAtHeight(scroller.scrollTop+16).from
      const selected=entries.findLast(item=>item.from<=top)
      setActive(selected?.from)
    }
    track()
    scroller.addEventListener('scroll',track)
    return ()=>scroller.removeEventListener('scroll',track)
  },[editor,body])

  function jump({from,anchor}:Section) {
    const view=editor.current!
    view.dispatch({selection:{anchor},effects:EditorView.scrollIntoView(from,{y:'start',yMargin:12})})
    view.focus()
    setActive(from)
  }

  return <nav className="note-outline" aria-label={tr('Table of contents')}>
    <div>
      <strong>{tr('Table of contents')}</strong>
      <button className="icon-button" aria-label={tr('Close table of contents')} onClick={close}><X size={15}/></button>
    </div>
    {!sections.length && <p>{tr('Add headings to the note to build a table of contents.')}</p>}
    {sections.map(section=><button key={section.from} title={section.label}
      style={{paddingInlineStart:10+section.depth*14}} aria-current={active===section.from?'location':undefined}
      onClick={()=>jump(section)}>{section.label}</button>)}
  </nav>
}
