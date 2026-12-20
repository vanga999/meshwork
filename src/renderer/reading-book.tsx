import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { epub,type Entry } from './reading-data.ts'
import { useText } from './language.ts'

async function pdf(data:ArrayBuffer) {
  const lib=await import('pdfjs-dist')
  lib.GlobalWorkerOptions.workerSrc=worker
  return lib.getDocument({data,useWasm:false,
    cMapUrl:new URL('./cmaps/',location.href).href,cMapPacked:true,
    standardFontDataUrl:new URL('./standard_fonts/',location.href).href}).promise
}
function canvas(width:number,height:number) {
  const element=document.createElement('canvas')
  element.width=width
  element.height=height
  return element
}
export async function importBook(file:File) {
  if (file.size>200*1024*1024) throw Error('Book exceeds 200 MB')
  const buffer=await file.arrayBuffer()
  const entry:Entry={id:crypto.randomUUID(),title:file.name.replace(/\.[^.]*$/,''),author:'',date:Date.now(),
    format:'PDF',page:1,count:1,clips:[]}
  if (/\.epub$/i.test(file.name)) {
    const {pages,chapters,title,author,image}=epub(new Uint8Array(buffer))
    entry.format='EPUB'
    entry.title=title||entry.title
    entry.author=author
    entry.count=pages.length
    entry.chapters=chapters
    if (image) {
      const bitmap=await createImageBitmap(new Blob([image.slice()]),{resizeWidth:240}).catch(()=>null)
      if (bitmap) {
        const cover=canvas(240,Math.min(bitmap.height,480))
        cover.getContext('2d')!.drawImage(bitmap,0,0)
        entry.cover=cover.toDataURL('image/jpeg',0.8)
        bitmap.close()
      }
    }
    return {entry,data:buffer}
  }
  const doc=await pdf(buffer.slice(0))
  try {
    entry.count=doc.numPages
    const info=(await doc.getMetadata()).info as {Title?:string;Author?:string}
    entry.title=info.Title||entry.title
    entry.author=info.Author||''
    const first=await doc.getPage(1)
    const viewport=first.getViewport({scale:Math.min(240/first.view[2],480/first.view[3])})
    const cover=canvas(viewport.width,viewport.height)
    await first.render({canvas:cover,viewport}).promise
    entry.cover=cover.toDataURL('image/jpeg',0.8)
    return {entry,data:buffer}
  } finally { void doc.loadingTask.destroy() }
}

function PdfPage({doc,page,zoom,ready}:{doc:PDFDocumentProxy;page:number;zoom:number;ready():void}) {
  const ref=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState({width:0,height:0})
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      setSize({width,height})
    })
    observer.observe(ref.current!.parentElement!)
    return ()=>observer.disconnect()
  },[])
  const [error,setError]=useState('')
  useEffect(()=>{
    if (size.width<=2 || size.height<=2) return
    let active=true
    let task:import('pdfjs-dist').RenderTask|undefined
    let text:import('pdfjs-dist').TextLayer|undefined
    const host=ref.current!
    setError('')
    async function render() {
      const {TextLayer}=await import('pdfjs-dist')
      const sheet=await doc.getPage(page)
      if (!active) return
      const original=sheet.getViewport({scale:1})
      // Fit the rotated page inside the stage, allowing for fractional CSS pixels.
      const fit=Math.min((size.width-1)/original.width,(size.height-1)/original.height)
      const scale=Math.min(fit*zoom,3200/Math.max(original.width,original.height))
      const viewport=sheet.getViewport({scale})
      const raster=canvas(viewport.width*2,viewport.height*2)
      raster.style.width=viewport.width+'px'
      raster.style.height=viewport.height+'px'
      const layer=document.createElement('div')
      layer.className='textLayer'
      host.style.setProperty('--total-scale-factor',String(scale))
      host.replaceChildren(raster,layer)
      task=sheet.render({canvas:raster,viewport,transform:[2,0,0,2,0,0]})
      await task.promise
      if (!active) return
      text=new TextLayer({container:layer,viewport,textContentSource:sheet.streamTextContent()})
      await text.render()
      if (active) ready()
    }
    void render().catch(e=>{if(active) setError(String(e))})
    return ()=>{
      active=false
      task?.cancel()
      text?.cancel()
      host.replaceChildren()
    }
  },[doc,page,zoom,ready,size])
  return <>{error && <p role="alert">{error}</p>}<div className="reading-pdf" ref={ref}/></>
}
export function Book({root,id,format,page,zoom,ready}:{root:string;id:string;format:'PDF'|'EPUB';page:number;zoom:number;ready():void}) {
  const tr=useText()
  const [content,setContent]=useState<string[]|PDFDocumentProxy>()
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true,document:PDFDocumentProxy|undefined
    void window.meshwork.readBook({root,id,format}).then(async data=>{
      if (!data) throw Error('Missing book')
      if (format==='EPUB') { if(active) setContent(epub(data).pages); return }
      document=await pdf(data.slice().buffer as ArrayBuffer)
      if (active) setContent(document)
      else void document.loadingTask.destroy()
    }).catch(e=>{if(active) setError(String(e))})
    return ()=>{active=false;void document?.loadingTask.destroy()}
  },[root,id,format])
  useEffect(()=>{if(Array.isArray(content)) ready()},[content,page,ready])
  if (!content) return <p>{error||tr('Loading…')}</p>
  if (Array.isArray(content)) return <div className="reading-prose" style={{fontSize:17*zoom}}>{content[page-1]}</div>
  return <PdfPage doc={content} page={page} zoom={zoom} ready={ready}/>
}
