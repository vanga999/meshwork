import { UserRound } from 'lucide-react'
import { useState } from 'react'
import { nicknameLimit, type PersonalProfile } from '../shared/personal-profile.ts'
import { AvatarPicker, useAvatarPicker } from './avatar-picker.tsx'
import { DialogForm } from './forms.tsx'

export function ProfileAvatar({ avatar }: { avatar: PersonalProfile['avatar'] }) {
  return <span className="profile-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : <UserRound />}</span>
}

export function PersonalSettingsDialog({ profile, close, save }: { profile: PersonalProfile; close(): void; save(profile: PersonalProfile): Promise<void> }) {
  const [nickname, setNickname] = useState(profile.nickname)
  const avatar = useAvatarPicker(profile.avatar)

  return <DialogForm title="Settings" action="Save changes" className="personal-settings-dialog" close={close} submitDisabled={avatar.pending} submit={() => save({ nickname, avatar: avatar.value() })}>
    <section className="personal-settings-profile" aria-labelledby="personal-profile-title">
      <h3 id="personal-profile-title">Personal profile</h3>
      <AvatarPicker picker={avatar} fileLabel="Profile image" preview={<ProfileAvatar avatar={avatar.avatar} />} />
      <label>Nickname<input value={nickname} maxLength={nicknameLimit} required autoComplete="nickname" onChange={(event) => setNickname(event.target.value)} /></label>
    </section>
  </DialogForm>
}
