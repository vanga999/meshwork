import { useText } from './language.ts'
import { useRef, useState, type ReactNode } from 'react'
import { avatarFormats, AvatarCropEditor, readAvatarCrop, renderAvatarCrop, type AvatarCrop } from './avatar-crop.tsx'
import { errorMessage } from './forms.tsx'

export function useAvatarPicker(initialAvatar: string | null) {
  const [avatar, setAvatar] = useState(initialAvatar)
  const [crop, setCrop] = useState<AvatarCrop>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function select(file: File) {
    setPending(true)
    setError('')
    try { setCrop(await readAvatarCrop(file)) }
    catch (error) { setError(errorMessage(error)) }
    finally { setPending(false) }
  }

  return {
    avatar, crop, pending, error, select,
    edit(update: (crop: AvatarCrop) => AvatarCrop) { setCrop((current) => current && update(current)) },
    remove() { setAvatar(null); setCrop(undefined); setError('') },
    value() { return crop ? renderAvatarCrop(crop) : avatar },
  }
}

export function AvatarPicker({ picker, fileLabel, preview }: { picker: ReturnType<typeof useAvatarPicker>; fileLabel: string; preview: ReactNode }) {
  const tr=useText()
  const input = useRef<HTMLInputElement>(null)
  const { avatar, crop, pending, error } = picker
  const hasAvatar = Boolean(avatar || crop)

  return <div className="avatar-editor">
    <div className="avatar-picker">
      {!crop && preview}
      <div>
        <div className="actions">
          <input ref={input} type="file" aria-label={fileLabel} accept={avatarFormats.join(',')} hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void picker.select(file)
          }} />
          <button type="button" className="button secondary" disabled={pending} onClick={() => input.current?.click()}>{hasAvatar ? tr("Change image") : tr("Choose image")}</button>
          {hasAvatar && <button type="button" className="button secondary" disabled={pending} onClick={picker.remove}>{tr("Remove")}</button>}
        </div>
        <p className="avatar-picker-hint muted">{tr("PNG, JPEG, or WebP up to 10 MB")}</p>
      </div>
    </div>
    {error && <p className="form-error" role="alert">{tr(error)}</p>}
    {crop && <AvatarCropEditor crop={crop} edit={picker.edit} />}
  </div>
}
