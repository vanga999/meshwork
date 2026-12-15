import { createElement as h, memo, type ReactNode, type MouseEvent } from 'react'
import { marked, type Token, type Tokens } from 'marked'
import { chatWebUrl } from '../shared/chat.ts'

// Only create known elements. Keep raw HTML as text and never fetch remote images.
function render(tokens:Token[]=[]):ReactNode {
  return tokens.map((token,key):ReactNode => {
    switch (token.type) {
      case 'space': return null
      case 'br': case 'hr': return h(token.type,{key})
      case 'text': return token.tokens ? render(token.tokens) : token.text
      case 'escape': return token.text
      case 'paragraph': return h('p',{key},render(token.tokens))
      case 'heading': return h('h'+token.depth,{key},render(token.tokens))
      case 'strong': case 'em': case 'del': case 'blockquote':
        return h(token.type,{key},render(token.tokens))
      case 'codespan': return h('code',{key},token.text)
      case 'code': return h('pre',{key},h('code',null,token.text))
      case 'list':
        return h(token.ordered ? 'ol' : 'ul',{key,start:token.ordered ? token.start : undefined},
          token.items.map((item:Tokens.ListItem,i:number)=>h('li',{key:i},
            item.task ? (item.checked ? '☑ ' : '☐ ') : null,render(item.tokens))))
      case 'table': {
        const row=(cells:Tokens.TableCell[],i:number)=>h('tr',{key:i},
          cells.map((cell,j)=>h(cell.header ? 'th' : 'td',{key:j},render(cell.tokens))))
        return h('div',{key,className:'chat-table'},h('table',null,
          h('thead',null,row(token.header,0)),h('tbody',null,token.rows.map(row))))
      }
      case 'image': return token.text || '[Image]'
      case 'link': {
        const href=chatWebUrl(token.href)
        const label=render(token.tokens)
        if (!href) return label
        return h('a',{key,href,title:href,onClick:(event:MouseEvent)=>{
          event.preventDefault()
          void window.meshwork.openChatLink(href).catch(()=>window.alert(href))
        }},label)
      }
      default: return token.raw
    }
  })
}

export const ChatMarkdown=memo(function ChatMarkdown({text}:{text:string}) {
  try {
    return h('div',{className:'chat-markdown'},render(marked.lexer(text,{gfm:true,breaks:true})))
  } catch {
    return h('p',{className:'chat-message-text'},text)
  }
})
