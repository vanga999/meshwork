import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChatMarkdown } from '../src/renderer/chat-markdown.ts'
import { chatWebUrl } from '../src/shared/chat.ts'

const reply=(text:string)=>renderToStaticMarkup(createElement(ChatMarkdown,{text}))

test('bot replies render Chinese emphasis, lists, citations and inline code',()=>{
  const html=reply('如果是 **一周出差**，建议携带\n\n**先补这几样**\n\n- **证件和行程**。[参考](https://example.org/travel)\n- **充电器**标注 `100–240 V`')
  assert.match(html,/<strong>一周出差<\/strong>/)
  assert.match(html,/<ul><li><strong>证件和行程<\/strong>/)
  assert.match(html,/<a href="https:\/\/example.org\/travel"[^>]*>参考<\/a>/)
  assert.match(html,/<code>100–240 V<\/code>/)
  assert.doesNotMatch(html,/\*\*|\[参考\]/)
})

test('reply formatting preserves code, quotes, line breaks and tables',()=>{
  const html=reply('## Plan\n\n> first\n> second\n\n~~~js\n**literal**\n~~~\n\n| A | B |\n|---|---|\n| 1 | 2 |')
  assert.match(html,/<h2>Plan<\/h2>/)
  assert.match(html,/<blockquote><p>first<br\/>second/)
  assert.match(html,/<pre><code>\*\*literal\*\*<\/code><\/pre>/)
  assert.match(html,/<th>A<\/th>/)
  assert.match(html,/<td>2<\/td>/)
})

test('bot output cannot inject HTML, load remote images or launch non-web links',()=>{
  const html=reply('<img src=x onerror=alert(1)>\n\n![alt](https://example.org/tracker) [local](file:///tmp/path) [bad](javascript:alert%281%29)')
  assert.doesNotMatch(html,/<img|<a |tracker/)
  assert.match(html,/alt local bad/)
  for (const url of ['javascript:alert(1)','file:///tmp/path','https://bad@host.test','data:text/html,x','//example.org',null]) {
    assert.equal(chatWebUrl(url),undefined)
  }
})
