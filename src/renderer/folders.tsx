import { useText } from './language.ts'
import { useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { DialogForm } from './forms.tsx'

export function FolderPicker({folders,value,change,label='Folder'}:{
  folders:string[]; value:string; change:(folder:string)=>void; label?:string
}) {
  const tr=useText()
  const [adding,setAdding] = useState(false)
  const [parent,setParent] = useState('')
  return <>
    <label>{tr(label)}
      <span className="input-group">
        <select value={adding ? parent : value} onChange={e => {
          if (adding) { setParent(e.target.value); change(e.target.value+value.slice(parent.length)) }
          else change(e.target.value)
        }}>
          <option value="">{tr("Library root")}</option>
          {folders.map(f => <option key={f} value={f}>{f.slice(0,-1)}</option>)}
        </select>
        <button type="button" className="button secondary" title={tr("New subfolder")} aria-label={tr("New subfolder")} aria-pressed={adding}
          onClick={() => { if (adding) change(parent); else setParent(value); setAdding(!adding) }}><FolderPlus size={16}/></button>
      </span>
    </label>
    {adding && <label>{tr("New subfolder")}<input required pattern=".*\S.*" autoFocus placeholder={tr("Projects/Design")} onChange={e => change(parent+(e.target.value.trim() ? e.target.value.trim()+'/' : ''))}/></label>}
  </>
}

export function FolderDialog({mode,folder,close,save}:{
  mode:'create'|'rename'|'remove'; folder:string; close():void; save(name:string):Promise<void>
}) {
  const tr=useText()
  const [name,setName] = useState(mode === 'rename' ? folder.split('/').at(-2)! : '')
  const remove = mode === 'remove'
  const action = remove ? tr("Delete") : mode === 'create' ? tr("Create") : tr("Rename")
  return <DialogForm title={action+' '+tr('folder')} action={action} destructive={remove} close={close} submitDisabled={!remove && !name.trim()} submit={() => save(name.trim())}>
    <p>{folder || tr('Library root')}</p>
    {remove ? <small>{tr("Only empty folders can be deleted.")}</small> :
      <label>{tr("Folder name")}<input autoFocus required value={name} onChange={e => setName(e.target.value)}
        placeholder={mode === 'create' ? tr("Projects/Design") : tr("Design")}/></label>}
  </DialogForm>
}
