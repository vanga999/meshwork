import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export default function MarkdownPreview({ body }: { body: string }) {
  return <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a: ({children}) => <span>{children}</span>,
    img: ({alt}) => <span>{alt}</span>,
  }}>{body}</Markdown>
}
