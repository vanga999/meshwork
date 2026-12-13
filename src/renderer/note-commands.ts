export const commands = [
  ['text','Text','文本 paragraph 正文',''],
  ['h1','Heading 1','一级标题 heading 1','# '],
  ['h2','Heading 2','二级标题 heading 2','## '],
  ['h3','Heading 3','三级标题 heading 3','### '],
  ['h4','Heading 4','四级标题 heading 4','#### '],
  ['ordered','Numbered list','有序列表 numbered list','1. '],
  ['bullet','Bulleted list','无序列表 bullet list','- '],
  ['code','Code block','代码块 code block','```'],
  ['quote','Quote','引用 blockquote','> '],
  ['divider','Divider','分隔线 horizontal rule hr', '***'],
  ['link','Link','链接 link url','[Link](https://)'],
  ['task','Action item','待办事项 todo checkbox 任务','- [ ] '],
  ['drawing','Drawing','画板 画图 绘图 画布 drawing board excalidraw',''],
  ['table','Table','表格 table','| Column 1 | Column 2 |\n| --- | --- |\n| Content | Content |'],
] as const
export type NoteCommand = typeof commands[number]

const prefix = /^(?:#{1,6} |[-*+] (?:\[[ xX]\] )?|\d+[.)] |> )/
export function slashQuery(before: string) {
  const match = /(?:^|\s)[/／]([\p{L}\d_-]*)$/u.exec(before)
  if (!match) return
  const query = match[1].toLowerCase()
  const options = commands.filter(([id,label,aliases]) => (id+' '+label+' '+aliases).includes(query))
  if (options.length) return { options, start: before.length-query.length-1 }
}

export function formatBlock(line:string, start:number, end:number, command:NoteCommand, tr:(text:string)=>string=text=>text): {insert:string; cursor:number; select?:number} {
  const [id,,,marker] = command
  const before = line.slice(0,start)
  const content = before.replace(prefix,'') + line.slice(end)
  if (id === 'code') return { insert: marker+'\n'+content+'\n'+marker+'\n', cursor:4+content.length }
  if (id === 'link') {
    const link=marker.replace('Link',tr('Link'))
    return {insert:before+link+line.slice(end),cursor:start+link.indexOf('https://'),select:8}
  }
  if (id === 'table') {
    const leading=before.trim() ? before+'\n\n' : ''
    const table=marker.replace(/Column 1|Column 2|Content/g,text=>tr(text))
    return {insert:leading+table+'\n\n'+line.slice(end),cursor:leading.length+2,select:tr('Column 1').length}
  }
  if (id === 'divider') {
    const insert = (before.trim() ? before+'\n\n' : '')+marker+'\n'
    return { insert:insert+line.slice(end), cursor:insert.length }
  }
  return { insert:marker+content, cursor:marker.length+before.replace(prefix,'').length }
}
