import assert from 'node:assert/strict'
import test from 'node:test'
import { clearSearches, recentSearches, rememberSearch } from '../src/renderer/search-history.ts'

test('recent searches trim, deduplicate, and clear only the active library',()=>{
  const data = new Map<string,string>()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>data.get(key) ?? null,
    setItem:(key:string,value:string)=>data.set(key,value),
    removeItem:(key:string)=>data.delete(key),
  }})
  for (const term of ['Kafka','设备',' kafka ','   ']) rememberSearch('/work',term)
  assert.deepEqual(recentSearches('/work'),['kafka','设备'])
  for (let i=0;i<12;i++) rememberSearch('/personal',String(i))
  assert.deepEqual(recentSearches('/personal'),['11','10','9','8','7','6','5','4','3','2'])
  clearSearches('/personal')
  assert.deepEqual(recentSearches('/personal'),[])
  assert.deepEqual(recentSearches('/work'),['kafka','设备'])
})
