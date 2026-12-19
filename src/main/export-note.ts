import { BrowserWindow, dialog } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { imageAsset } from '../shared/note-image.ts'
import { loadBoard, readNoteImage, boardPreview, scanLibrary } from '../runtime/library.ts'
import { drawingPdfHtml, notePdfHtml } from '../runtime/note-pdf.ts'
import { z } from 'zod'
import { linkedBoard } from '../shared/boards.ts'
import { noteTarget, noteTitle } from '../shared/library.ts'

export async function exportNotePdf(parent:BrowserWindow,root:string,raw:unknown,debug:boolean) {
  const input=noteTarget.parse(raw)
  if (/\.excalidraw$/i.test(input.path)) {
    const board = await loadBoard(root,input)
    if (board.revision !== input.revision) throw new Error('Drawing changed. Refresh before exporting.')
    const png = z.object({png:z.string().max(40*1024*1024)}).parse(raw).png
    const title = board.path.split('/').at(-1)!.replace(/\.excalidraw$/i,'')
    return printPdf(parent,title,async () => drawingPdfHtml(title,png))
  }
  const library=await scanLibrary(root)
  const note=library.notes.find(n=>n.path===input.path)
  if (input.root!==root || !note || note.revision!==input.revision) throw new Error('Note changed. Refresh before exporting.')
  const title=noteTitle(note,debug)
  return printPdf(parent,title,async () => notePdfHtml(title,note.body,async href=>{
    const path=imageAsset(note.path,href)
    if (path) return readNoteImage(root,{root,path}).catch(()=>'')
    const board=linkedBoard(note.path,href,library.boards)
    return board ? boardPreview(root,{root,path:board.path}) : ''
  }))
}

async function printPdf(parent:BrowserWindow,title:string,render:()=>Promise<string>) {
  const choice=await dialog.showSaveDialog(parent,{
    defaultPath:title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')+'.pdf',
    filters:[{name:'PDF',extensions:['pdf']}],
  })
  if (choice.canceled || !choice.filePath) return
  if (!/\.pdf$/i.test(choice.filePath)) throw new Error('Choose a PDF filename.')
  const html=await render()
  const print=new BrowserWindow({show:false,webPreferences:{sandbox:true,javascript:false,nodeIntegration:false,contextIsolation:true}})
  // A drawing can exceed Chromium's URL length limit. Use a private temporary file.
  let directory:string|undefined
  try {
    directory=await mkdtemp(join(tmpdir(),'meshwork-print-'))
    const file=join(directory,'note.html')
    await writeFile(file,html,{mode:0o600})
    await print.loadFile(file)
    const pdf=await print.webContents.printToPDF({printBackground:true,preferCSSPageSize:true,pageSize:'A4'})
    await writeFile(choice.filePath,pdf)
  } finally {
    print.destroy()
    if (directory) await rm(directory,{recursive:true,force:true})
  }
}
