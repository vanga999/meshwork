import { useId, useRef, useState } from 'react'
import { Plus, Tag, X } from 'lucide-react'
import { useText } from './language.ts'
import { tagName } from '../shared/library.ts'

export function NoteTagBar({tags,counts,locked,busy,change,filter}: {
  tags:string[]; counts:[string,number][]; locked:boolean; busy:boolean
  change(tags:string[]):void; filter?(tag:string):void
}) {
  const tr=useText()
  const pickerId=useId()
  const picker=useRef<HTMLDivElement>(null)
  const [query,setQuery]=useState('')
  const candidate=tagName.safeParse(query).data
  const available=counts.filter(([tag])=>!tags.includes(tag) && tag.toLowerCase().includes(query.trim().toLowerCase()))
  function add(tag:string) {
    if (busy || tags.includes(tag)) return
    change([...tags,tag])
    picker.current?.hidePopover()
  }
  return <div className="note-tags" role="group" aria-label={tr('Tags')}>
    {tags.map(tag=><div key={tag} className="note-tag">
      {filter ? <button type="button" disabled={locked} title={tr('Filter by {}',tag)} onClick={()=>filter(tag)}>{tag}</button> : <span>{tag}</span>}
      <button type="button" disabled={busy} aria-label={tr('Remove {}',tag)} title={tr('Remove {}',tag)}
        onClick={()=>change(tags.filter(t=>t!==tag))}><X size={12}/></button>
    </div>)}
    <button type="button" className="add-tag" disabled={busy} popoverTarget={pickerId}><Tag size={13}/>{tr('Add tag')}</button>
    <div id={pickerId} className="tag-picker" popover="auto" ref={picker} onToggle={event=>{
      if (event.newState==='open') event.currentTarget.querySelector('input')?.focus()
      else setQuery('')
    }}>
      <input aria-label={tr('Find or create a tag')} placeholder={tr('Find or create a tag')} value={query}
        onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{
          if (event.key!=='Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (candidate) add(candidate)
        }}/>
      {query.trim() && (!candidate ? <small>{tr('Use up to 64 letters, numbers, spaces, underscores or hyphens.')}</small>
        : tags.includes(candidate) ? <small>{tr('Already tagged')}</small>
        : !available.some(([tag])=>tag===candidate) && <button type="button" onClick={()=>add(candidate)}><Plus size={14}/>{candidate}</button>)}
      {available.map(([tag,count])=><button type="button" key={tag} onClick={()=>add(tag)}>{tag}<small>{count}</small></button>)}
      {!query && !available.length && <small>{tr('Type a tag and press Enter.')}</small>}
    </div>
  </div>
}
