import { Monitor, Moon, Sun, UserRound } from 'lucide-react'
import { applyAppearance, savedAppearance, type Appearance } from './appearance.ts'
import { useLayoutEffect, useState } from 'react'
import { nicknameLimit, type PersonalProfile } from '../shared/personal-profile.ts'
import { AvatarPicker, useAvatarPicker } from './avatar-picker.tsx'
import { DialogForm } from './forms.tsx'

export function ProfileAvatar({ avatar }: { avatar: PersonalProfile['avatar'] }) {
  return <span className="profile-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : <UserRound />}</span>
}

export function PersonalSettingsDialog({ profile, close, save }: { profile: PersonalProfile; close(): void; save(profile: PersonalProfile, appearance: Appearance): Promise<void> }) {
  const [appearance, setAppearance] = useState(savedAppearance)
  useLayoutEffect(() => {
    applyAppearance(appearance)
    return () => applyAppearance(savedAppearance())
  }, [appearance])
  const [nickname, setNickname] = useState(profile.nickname)
  const avatar = useAvatarPicker(profile.avatar)

  return <DialogForm title="Settings" action="Save changes" className="personal-settings-dialog" close={close} submitDisabled={avatar.pending} submit={() => save({ nickname, avatar: avatar.value() }, appearance)}>
    <section aria-labelledby="appearance-title">
      <h3 id="appearance-title">Appearance</h3>
      <div className="segment appearance-options">
        {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as const).map(([value, label, Icon]) =>
          <button type="button" key={value} className={value === appearance ? 'selected' : ''} aria-pressed={value === appearance} onClick={() => setAppearance(value)}>
            <Icon size={16}/>{label}
          </button>)}
      </div>
    </section>
    <section className="personal-settings-profile" aria-labelledby="personal-profile-title">
      <h3 id="personal-profile-title">Personal profile</h3>
      <AvatarPicker picker={avatar} fileLabel="Profile image" preview={<ProfileAvatar avatar={avatar.avatar} />} />
      <label>Nickname<input value={nickname} maxLength={nicknameLimit} required autoComplete="nickname" onChange={(event) => setNickname(event.target.value)} /></label>
    </section>
  </DialogForm>
}
