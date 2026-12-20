import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Pencil, Unlink, X } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import { useText } from './language.ts'
import { linkAt, linkMarkdown } from './note-link.ts'

type Anchor=Pick<DOMRect,'top'|'bottom'|'left'>
type Draft={from:number;to:number;label:string;href:string;rect:Anchor;editing:boolean}

function position(element:HTMLElement,rect:Anchor) {
  const {offsetWidth:w,offsetHeight:h}=element
  element.style.left=Math.max(8,Math.min(rect.left,innerWidth-w-8))+'px'
  element.style.top=Math.max(8,rect.top>=h+14 ? rect.top-h-6 : Math.min(innerHeight-h-8,rect.bottom+6))+'px'
}

function LinkForm({draft,close,apply}:{draft:Draft;close():void;apply(value:string):void}) {
  const tr=useText()
  const dialog=useRef<HTMLDialogElement>(null)
  const [text,setText]=useState(draft.label)
  const [address,setAddress]=useState(draft.href)
  const markdown=linkMarkdown(text,address)
  useLayoutEffect(()=>{
    const element=dialog.current!
    element.showModal()
    position(element,draft.rect)
    element.querySelectorAll('input')[draft.label && !draft.href ? 1 : 0].focus()
  },[draft])
  return <dialog ref={dialog} className="note-link-dialog" aria-label={tr('Link')}
    onCancel={close} onClick={e=>{if(e.target===e.currentTarget) close()}}>
    <form onSubmit={e=>{e.preventDefault(); if (markdown) apply(markdown)}}>
      <label>{tr('Text')}<input value={text} placeholder={tr('Enter text')} onChange={e=>setText(e.target.value)}/></label>
      <label>{tr('Link')}<input type="url" required value={address} placeholder={tr('Paste or enter link')}
        onChange={e=>setAddress(e.target.value)} aria-invalid={!!address && !markdown}/></label>
      <button type="button" className="icon-button" aria-label={tr('Close')} onClick={close}><X size={15}/></button>
      <button className="button primary" disabled={!markdown}>{tr('Confirm')}</button>
      {address && !markdown && <small role="alert">{tr('Enter a valid HTTP or HTTPS link.')}</small>}
    </form>
  </dialog>
}

export function useNoteLinks(editor:RefObject<EditorView|null>) {
  const tr=useText()
  const [draft,setDraft]=useState<Draft>()
  const timer=useRef<number | undefined>(undefined)
  const keep=()=>clearTimeout(timer.current)
  function dismiss() {
    keep()
    setDraft(undefined)
  }
  function leave() {
    keep()
    timer.current=window.setTimeout(()=>setDraft(d=>d?.editing?d:undefined),200)
  }
  useLayoutEffect(()=>keep,[])
  useLayoutEffect(()=>{
    if (!draft || draft.editing) return
    function escape(event:KeyboardEvent) { if (event.key==='Escape') dismiss() }
    window.addEventListener('scroll',dismiss,true)
    window.addEventListener('resize',dismiss)
    window.addEventListener('keydown',escape)
    return ()=>{
      window.removeEventListener('scroll',dismiss,true)
      window.removeEventListener('resize',dismiss)
      window.removeEventListener('keydown',escape)
    }
  },[draft])
  function open(href:string) {
    dismiss()
    if (href.startsWith('meshwork://read/')) {
      window.dispatchEvent(new CustomEvent('reading-link',{detail:href}))
      return
    }
    void window.meshwork.openChatLink(href).catch(()=>window.alert(tr('Could not open link.')))
  }
  function insert(from:number,to:number,label='') {
    const view=editor.current!
    const link=linkAt(view.state,from)
    const rect=view.coordsAtPos(from) ?? view.dom.getBoundingClientRect()
    keep()
    setDraft({...(link??{from,to,label,href:''}),rect,editing:true})
  }
  function apply(value:string) {
    const view=editor.current
    if (!view || !draft || view.state.readOnly) return
    const {from,to}=draft
    dismiss()
    view.dispatch({changes:{from,to,insert:value},selection:{anchor:from+value.length},scrollIntoView:true,userEvent:'input.complete'})
    view.focus()
  }
  function target(event:MouseEvent,view:EditorView) {
    const element=(event.target as Element).closest<HTMLElement>('[data-link-from]')
    if (!element || !view.contentDOM.contains(element)) return
    const link=linkAt(view.state,Number(element.dataset.linkFrom))
    if (link) return {...link,rect:element.getBoundingClientRect()}
  }
  const handlers={
    mouseover(event:MouseEvent,view:EditorView) {
      const link=target(event,view)
      if (!link) return
      keep()
      setDraft({...link,editing:false})
    },
    mouseout(event:MouseEvent) {
      if ((event.target as Element).closest('[data-link-from]')) leave()
    },
    click(event:MouseEvent,view:EditorView) {
      const link=target(event,view)
      if (!link || event.button!==0 || event.shiftKey || !view.state.selection.main.empty) return false
      event.preventDefault()
      open(link.href)
      return true
    },
  }
  const ui=draft && createPortal(draft.editing
    ? <LinkForm draft={draft} close={()=>{dismiss();editor.current?.focus()}} apply={apply}/>
    : <div className="note-link-tools" ref={node=>{if(node) position(node,draft.rect)}}
        onMouseEnter={keep} onMouseLeave={leave}>
        <button type="button" title={draft.href} onClick={()=>open(draft.href)}>{draft.href}</button>
        {!editor.current?.state.readOnly && <>
          <button type="button" className="icon-button" aria-label={tr('Edit link')} title={tr('Edit link')}
            onClick={()=>{keep();setDraft({...draft,editing:true})}}><Pencil size={16}/></button>
          <button type="button" className="icon-button" aria-label={tr('Remove link')} title={tr('Remove link')}
            onClick={()=>apply(draft.label)}><Unlink size={16}/></button>
        </>}
      </div>,editor.current?.dom.closest('dialog')??document.body)
  return {handlers,insert,dismiss,ui}
}
