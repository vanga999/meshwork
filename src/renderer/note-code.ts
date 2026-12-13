import { common, createLowlight } from 'lowlight'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import powershell from 'highlight.js/lib/languages/powershell'
import groovy from 'highlight.js/lib/languages/groovy'

const highlighter=createLowlight({...common,dockerfile,powershell,groovy})
const names:Record<string,string>={
  plaintext:'Plain text',javascript:'JavaScript',typescript:'TypeScript',cpp:'C++',csharp:'C#',
  html:'HTML',xml:'XML',yaml:'YAML',json:'JSON',sql:'SQL',css:'CSS',scss:'SCSS',graphql:'GraphQL',
  ini:'INI / TOML',objectivec:'Objective-C',powershell:'PowerShell',php:'PHP',vbnet:'VB.NET',
  'php-template':'PHP Template','python-repl':'Python REPL',wasm:'WebAssembly',
}
const aliases=new Map(Object.entries({
  js:'javascript',ts:'typescript',py:'python',sh:'bash',rb:'ruby',rs:'rust',cs:'csharp',
  'c#':'csharp','c++':'cpp',yml:'yaml',md:'markdown',golang:'go',text:'plaintext',txt:'plaintext',
}))
export function languageId(tag:string) {
  const id=tag.toLowerCase()
  return aliases.get(id) ?? id
}

export const languages=['plaintext',...[...highlighter.listLanguages(),'html'].filter(id=>id!=='plaintext').sort()]
export function languageName(id:string) {
  return Object.hasOwn(names,id) ? names[id] : id.charAt(0).toUpperCase()+id.slice(1)
}

const autoLanguages=['javascript','go','python','java','cpp','csharp','typescript','rust','sql','json','xml','bash','yaml','css','ruby','php']
type Token = {from:number; to:number; kind:string}

export function colorCode(source:string, language:string) {
  language=languageId(language)
  const tokens:Token[]=[]
  let detected=''
  if (!source || language==='plaintext') return {tokens,detected}
  if (!language) {
    const sample=source.slice(0,2048)
    detected=/^\s*type\s+(?:\w+\s+)?struct\s*\{/m.test(sample) ? 'go' :
      highlighter.highlightAuto(sample,{subset:autoLanguages}).data?.language ?? ''
  }
  const id=language || detected
  if (!id || !highlighter.registered(id)) return {tokens,detected}
  const tree=highlighter.highlight(id,source)
  let pos=0
  function visit(nodes:typeof tree.children, parent='') {
    for (const node of nodes) {
      if (node.type==='text') {
        const from=pos
        pos+=node.value.length
        if (parent && pos>from) tokens.push({from,to:pos,kind:parent})
      } else if (node.type==='element') {
        const classes=node.properties.className
        visit(node.children,Array.isArray(classes) ? classes.join(' ') : parent)
      }
    }
  }
  visit(tree.children)
  return {tokens,detected}
}

// The first word is the language. Keep indentation, fence length and additional attributes.
export function fenceLanguage(line:string) {
  const match=/^(?:`{3,}|~{3,})[ \t]*(\S*)/.exec(line)
  if (!match) return
  const id=match[1]
  return {id,from:match[0].length-id.length,to:match[0].length}
}
