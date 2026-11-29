import { UserRound } from 'lucide-react'
import { useRef, useState } from 'react'
import { nicknameLimit, type PersonalProfile } from '../shared/personal-profile.ts'
import { avatarFormats, AvatarCropEditor, readAvatarCrop, renderAvatarCrop, type AvatarCrop } from './avatar-crop.tsx'
import { DialogForm, errorMessage } from './forms.tsx'

export function ProfileAvatar({ avatar }: { avatar: PersonalProfile['avatar'] }) {
  return <span className="profile-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : <UserRound />}</span>
}

export function PersonalSettingsDialog({ profile, close, save }: { profile: PersonalProfile; close(): void; save(profile: PersonalProfile): Promise<void> }) {
  const [nickname, setNickname] = useState(profile.nickname)
  const [avatar, setAvatar] = useState(profile.avatar)
  const [crop, setCrop] = useState<AvatarCrop>()
  const [avatarPending, setAvatarPending] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const hasAvatar = Boolean(avatar || crop)

  async function selectAvatar(file: File) {
    setAvatarPending(true)
    setAvatarError('')
    try { setCrop(await readAvatarCrop(file)) }
    catch (error) { setAvatarError(errorMessage(error)) }
    finally { setAvatarPending(false) }
  }

  return <DialogForm title="Settings" action="Save changes" className="personal-settings-dialog" close={close} submitDisabled={avatarPending} submit={() => save({ nickname, avatar: crop ? renderAvatarCrop(crop) : avatar })}>
    <section className="personal-settings-profile" aria-labelledby="personal-profile-title">
      <h3 id="personal-profile-title">Personal profile</h3>
      <div className="profile-avatar-picker">
        {!crop && <ProfileAvatar avatar={avatar} />}
        <div>
          <div className="actions">
            <input ref={fileInput} type="file" aria-label="Profile image" accept={avatarFormats.join(',')} hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void selectAvatar(file)
            }} />
            <button type="button" className="button secondary" disabled={avatarPending} onClick={() => fileInput.current?.click()}>{hasAvatar ? 'Change image' : 'Choose image'}</button>
            {hasAvatar && <button type="button" className="button secondary" disabled={avatarPending} onClick={() => { setAvatar(null); setCrop(undefined); setAvatarError('') }}>Remove</button>}
          </div>
          <p className="profile-avatar-hint muted">PNG, JPEG, or WebP up to 10 MB</p>
        </div>
      </div>
      {avatarError && <p className="form-error" role="alert">{avatarError}</p>}
      {crop && <AvatarCropEditor crop={crop} edit={(update) => setCrop((current) => current && update(current))} />}
      <label>Nickname<input value={nickname} maxLength={nicknameLimit} required autoComplete="nickname" onChange={(event) => setNickname(event.target.value)} /></label>
    </section>
  </DialogForm>
}
