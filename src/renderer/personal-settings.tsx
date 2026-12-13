import { Monitor, Moon, Sun, UserRound } from 'lucide-react'
import { applyAppearance, savedAppearance, type Appearance } from './appearance.ts'
import { useLayoutEffect, useState } from 'react'
import { nicknameLimit, type PersonalProfile } from '../shared/personal-profile.ts'
import { AvatarPicker, useAvatarPicker } from './avatar-picker.tsx'
import { appleKinds, AppleSourcePicker, type AppleSelection } from './apple-settings.tsx'
import { errorMessage } from './forms.tsx'

export function ProfileAvatar({ avatar }: { avatar: PersonalProfile['avatar'] }) {
  return <span className="profile-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : <UserRound />}</span>
}

export function PersonalSettings({ librarySettings, profile, selection, appearance, preview, close, save }: {
  librarySettings(element:HTMLElement | null):void
  selection: AppleSelection; profile: PersonalProfile; appearance: Appearance
  preview(value: Appearance): void; close(): void
  save(profile: PersonalProfile, appearance: Appearance, selection: AppleSelection): Promise<void>
}) {
  const [draft, setDraft] = useState(selection)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useLayoutEffect(() => { applyAppearance(appearance) }, [appearance])
  useLayoutEffect(() => () => {
    const saved = savedAppearance()
    applyAppearance(saved)
    preview(saved)
  }, [preview])
  const [nickname, setNickname] = useState(profile.nickname)
  const avatar = useAvatarPicker(profile.avatar)

  return <div className="content-page personal-settings">
    <form className="form preferences" onSubmit={async event => {
      event.preventDefault()
      if (busy || avatar.pending) return
      setBusy(true)
      setError('')
      try { await save({ nickname, avatar: avatar.value() }, appearance, draft) }
      catch (e) { setError(errorMessage(e)) }
      finally { setBusy(false) }
    }}>
      <h1>Personal settings</h1>
      <section className="personal-settings-profile" aria-labelledby="personal-profile-title">
        <h3 id="personal-profile-title">Personal profile</h3>
        <div className="profile-fields">
          <AvatarPicker picker={avatar} fileLabel="Profile image" preview={<ProfileAvatar avatar={avatar.avatar} />} />
          <label>Nickname<input value={nickname} maxLength={nicknameLimit} required autoComplete="nickname" onChange={(event) => setNickname(event.target.value)} /></label>
        </div>
      </section>
      <section className="theme-row" aria-labelledby="appearance-title">
        <h3 id="appearance-title">Appearance</h3>
        <div className="segment appearance-options">
          {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as const).map(([value, label, Icon]) =>
            <button type="button" key={value} className={value === appearance ? 'selected' : ''} aria-pressed={value === appearance} onClick={() => preview(value)}>
              <Icon size={16}/>{label}
            </button>)}
        </div>
      </section>
      <section className="library-settings" aria-labelledby="library-title">
        <h3 id="library-title">Document library</h3>
        <div ref={librarySettings}/>
      </section>
      {window.meshwork.platform === 'darwin' && <section aria-labelledby="apple-title">
        <h3 id="apple-title">Calendar &amp; Reminders</h3>
        {appleKinds.map(kind => <AppleSourcePicker key={kind} kind={kind} selection={draft[kind]}
          change={ids => setDraft(current => ({ ...current, [kind]: ids }))} />)}
        <small className="muted">macOS requests full access. Changes you make in Meshwork are saved to the selected Apple calendar or list.</small>
      </section>}
      <footer className="form-footer">
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy || avatar.pending}>{busy ? 'Saving…' : 'Save changes'}</button>
      </footer>
    </form>
  </div>
}
