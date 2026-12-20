import { marked, type Token, type Tokens } from 'marked'

// Rich paste wraps each styled run on a single line. Keep the original text literal.
export function previewText(text: string) {
  return text.replace(/<span style="[^"\r\n]+">(.*?)<\/span>/g, '$1')
}

export function noteText(body: string) {
  return previewText(
    body.replace(/!\[Image\]\((?:\.\.\/)*assets\/image-[a-f0-9-]+\.png\)/g,'[Image]')
      .replace(/ <!--mw:.*?-->/g,'')
      .replace(/\[!\[Drawing\]\(assets\/[\da-f-]+\.excalidraw\.png\)\]\(assets\/[\da-f-]+\.excalidraw\)/g,'[Drawing]')
  )
}

// Flatten the Markdown tree without rendering HTML or loading link destinations.
// Sharing and search still use the original text.
function visible(tokens:Token[]=[], separator=''):string {
  return tokens.map((token):string=>{
    switch (token.type) {
      case 'br': case 'space': case 'hr': return ' '
      case 'list': return visible(token.items,' ')
      case 'list_item': case 'blockquote': return visible(token.tokens,' ')
      case 'table': return [token.header,...token.rows].flat()
        .map((cell:Tokens.TableCell)=>visible(cell.tokens)).join(' ')
      case 'html': return ''
      case 'image': return token.text || '[Image]'
      default:
        if ('tokens' in token && token.tokens) return visible(token.tokens)
        return 'text' in token ? token.text : ''
    }
  }).join(separator)
}

export function listText(body:string) {
  const text=noteText(body)
  try {
    return visible(marked.lexer(text,{gfm:true}),' ').replace(/\s+/g,' ').trim()
  } catch {
    return text.trim()
  }
}

export function noteSummary(body:string) {
  return listText(body.replace(/^# .*\r?\n/, '').slice(0,4096)).slice(0,100)
}
