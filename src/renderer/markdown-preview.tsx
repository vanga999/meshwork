import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { embeddedPath, linkedBoard, type BoardInfo } from '../shared/boards.ts'

function DrawingPreview({ root, board, open }: { root:string; board:BoardInfo; open(path:string):void }) {
  const [image,setImage] = useState('')
  useEffect(() => {
    let active = true
    if (embeddedPath.test(board.path)) void window.meshwork.boardPreview({root,path:board.path})
      .then(data => { if (active) setImage('data:image/png;base64,'+data) }).catch(() => {})
    return () => { active = false }
  },[root,board.path,board.modified])
  return <button className="drawing-preview" title={board.path} onClick={() => open(board.path)}>
    {image && <img alt="Drawing" src={image}/>}Edit drawing
  </button>
}

export default function MarkdownPreview({ body, root, path, boards, open }: {
  body:string; root:string; path:string; boards:BoardInfo[]; open(path:string):void
}) {
  return <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a: ({href,children}) => {
      const board = href && linkedBoard(path,href,boards)
      return board ? <DrawingPreview root={root} board={board} open={open}/> : <span>{children}</span>
    },
    img: ({alt}) => <span>{alt}</span>,
  }}>{body}</Markdown>
}
