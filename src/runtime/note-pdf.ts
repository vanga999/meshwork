import { imagePath } from '../shared/note-image.ts'
import { Marked } from 'marked'
import { noteSpan } from '../shared/note-style.ts'

const escapeText=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

export async function notePdfHtml(title:string, body:string, preview:(href:string)=>Promise<string>) {
  const images=new Map<string,Promise<string>>()
  const loaded=new Map<string,string>()
  const markdown=new Marked({
    breaks:true,
    async:true,
    async walkTokens(token) {
      if (token.type!=='image') return
      const href=token.href
      const board=/^assets\/[\da-f-]{36}\.excalidraw\.png$/.test(href)
      if (!board && !imagePath.test(href.replace(/^(?:\.\.\/)+/,''))) return
      if (!images.has(href)) images.set(href,preview(board ? href.slice(0,-4) : href))
      loaded.set(href,await images.get(href)!)
    },
    renderer:{
      html({text}) {
        if (text==='</span>' || noteSpan(text)) return text
        if (text.startsWith('<!--')) return ''
        return escapeText(text)
      },
      image({href,text}) {
        const data=loaded.get(href)
        return data ? '<img src="data:image/png;base64,'+data+'">' : escapeText('['+(text || 'Image')+']')
      },
      link(token) {
        if (/^https?:\/\//i.test(token.href)) return false
        return this.parser.parseInline(token.tokens)
      },
    },
  })
  const content=await markdown.parse(body,{async:true})
  return pdfPage(title,content,/^# ([^\r\n]*)/.exec(body)?.[1].trim()===title)
}

export function drawingPdfHtml(title:string,png:string) {
  if (!/^iVBORw0KGgo[a-zA-Z0-9+/]*={0,2}$/.test(png)) throw new Error('Invalid drawing preview.')
  return pdfPage(title,'<img src="data:image/png;base64,'+png+'">',false)
}

function pdfPage(title:string,content:string,hasHeading:boolean) {
  const name=escapeText(title)
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${name}</title>
<style>
@page { size:A4; margin:18mm 17mm }
body { margin:0; color:#24262b; font:11pt/1.75 system-ui,"PingFang SC",sans-serif; overflow-wrap:anywhere; -webkit-print-color-adjust:exact }
h1,h2,h3,h4,h5,h6 { line-height:1.35; margin:1em 0 .45em; break-after:avoid }
h1 { font-size:22pt; margin-top:0; padding-bottom:.4em; border-bottom:1px solid #ddd }
h2 { font-size:16pt }
p,ol,ul { margin:.6em 0; orphans:2; widows:2 }
li p { margin:0 }
blockquote { margin:1em 0; padding-left:1em; border-left:3px solid #d3d5d9; color:#525762 }
pre,code { font:9.5pt/1.55 ui-monospace,monospace; background:#f3f4f6; border-radius:4px }
pre { white-space:pre-wrap; padding:12px }
table { border-collapse:collapse; width:100%; table-layout:fixed }
th,td { border:1px solid #d3d5d9; text-align:left; padding:5px 8px }
th { background:#f3f4f6 }
tr,img { break-inside:avoid }
img { display:block; margin:1em auto; max-width:100%; max-height:235mm }
a { color:#285ca4 }
</style></head><body>${hasHeading?'':'<h1>'+name+'</h1>'}${content}</body></html>`
}
