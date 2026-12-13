import { createContext, useContext } from 'react'
import chinese from './zh-CN.json' with { type:'json' }

export type Language = 'en' | 'zh-CN'
const key='meshwork.language'

export function savedLanguage():Language {
  return localStorage.getItem(key)==='zh-CN' ? 'zh-CN' : 'en'
}

export function saveLanguage(language:Language) {
  localStorage.setItem(key,language)
}

export function translate(language:Language, text:string):string {
  return language==='zh-CN' && Object.hasOwn(chinese,text) ? chinese[text as keyof typeof chinese] : text
}

function translator(language:Language) {
  function text(key:string,value?:string|number) {
    const label=translate(language,key)
    return value===undefined ? label : label.replace('{}',()=>String(value))
  }
  return Object.assign(text,{language})
}

const translators={en:translator('en'),'zh-CN':translator('zh-CN')}
export const LanguageContext=createContext<Language>('en')
export function useText() {
  return translators[useContext(LanguageContext)]
}
