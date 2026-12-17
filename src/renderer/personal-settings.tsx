import { savedLanguage, type Language, useText } from './language.ts'
import { Monitor, Moon, Sun, UserRound } from 'lucide-react'
import { applyAppearance, savedAppearance, type Appearance } from './appearance.ts'
import { useLayoutEffect, useState } from 'react'
import { nicknameLimit, type PersonalProfile } from '../shared/personal-profile.ts'
import { AvatarPicker, useAvatarPicker } from './avatar-picker.tsx'
import { appleKinds, AppleSourcePicker, TaskCalendarSettings, type AppleSelection } from './apple-settings.tsx'
import { errorMessage } from './forms.tsx'

export function ProfileAvatar({ avatar }: { avatar: PersonalProfile['avatar'] }) {
  return <span className="profile-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : <UserRound />}</span>
}

export function PersonalSettings({ libraryRoot, language, previewLanguage, librarySettings, profile, selection, appearance, preview, close, save }: {
  libraryRoot:string; language:Language; previewLanguage(language:Language):void
  librarySettings(element:HTMLElement | null):void
  selection: AppleSelection; profile: PersonalProfile; appearance: Appearance
  preview(value: Appearance): void; close(): void
  save(profile: PersonalProfile, appearance: Appearance, selection: AppleSelection): Promise<void>
}) {
  const tr=useText()
  const [draft, setDraft] = useState(selection)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useLayoutEffect(() => { applyAppearance(appearance) }, [appearance])
  useLayoutEffect(() => () => {
    const saved = savedAppearance()
    applyAppearance(saved)
    preview(saved)
    previewLanguage(savedLanguage())
  }, [preview,previewLanguage])
  const [notchEnabled,setNotchEnabled] = useState(profile.notchEnabled !== false)
  const [sync,setSync]=useState(()=>({
    enabled:!!profile.taskCalendar && profile.taskCalendar.root===libraryRoot,
    calendar:profile.taskCalendar?.calendar ?? '',minutes:profile.taskCalendar?.minutes ?? 30,root:libraryRoot,
  }))
  const syncEnabled=sync.enabled && sync.root===libraryRoot && !!libraryRoot
  const [debugMode,setDebugMode] = useState(profile.debugMode)
  const [nickname, setNickname] = useState(profile.nickname)
  const avatar = useAvatarPicker(profile.avatar)
  const libraryProfile = profile.libraryProfile
  const [publish,setPublish] = useState(libraryProfile?.publish ?? false)

  return <div className="content-page personal-settings">
    <form className="form preferences" onSubmit={async event => {
      event.preventDefault()
      if (busy || avatar.pending) return
      setBusy(true)
      setError('')
      const taskCalendar=syncEnabled && draft.events.includes(sync.calendar)
        ? {root:libraryRoot,calendar:sync.calendar,minutes:sync.minutes} : undefined
      try { await save({ taskCalendar, nickname, avatar: avatar.value(), debugMode, notchEnabled,
        libraryProfile:libraryProfile && {...libraryProfile,publish} }, appearance, draft) }
      catch (e) { setError(errorMessage(e)) }
      finally { setBusy(false) }
    }}>
      <h1>{tr("Personal settings")}</h1>
      <section className="personal-settings-profile" aria-labelledby="personal-profile-title">
        <h3 id="personal-profile-title">{tr("Personal profile")}</h3>
        <div className="profile-fields">
          <AvatarPicker picker={avatar} fileLabel={tr("Profile image")} preview={<ProfileAvatar avatar={avatar.avatar} />} />
          <label>{tr("Nickname")}<input value={nickname} maxLength={nicknameLimit} required autoComplete="nickname" onChange={(event) => setNickname(event.target.value)} /></label>
        </div>
        {libraryProfile && (libraryProfile.unavailable
          ? <small className="muted">{tr("Library profile unavailable. Only local settings can be saved.")}</small>
          : <div>
            {libraryProfile.publish ? <strong>{tr("Profile synced through this library")}</strong> :
              <label className="checkbox-label">
                <input type="checkbox" checked={publish} disabled={busy || libraryProfile.root!==libraryRoot}
                  onChange={event=>setPublish(event.target.checked)}/>
                {tr("Save nickname and avatar in this library")}
              </label>}
            <small className="muted">{tr("Choose the same iCloud Drive folder on all devices. Anyone with folder access can see this profile.")}</small>
          </div>)}
      </section>
      <section className="theme-row" aria-labelledby="appearance-title">
        <h3 id="appearance-title">{tr("Appearance")}</h3>
        <div className="segment appearance-options">
          {([['light', tr("Light"), Sun], ['dark', tr("Dark"), Moon], ['system', tr("System"), Monitor]] as const).map(([value, label, Icon]) =>
            <button type="button" key={value} className={value === appearance ? 'selected' : ''} aria-pressed={value === appearance} onClick={() => preview(value)}>
              <Icon size={16}/>{label}
            </button>)}
        </div>
      </section>
      <section className="theme-row" aria-labelledby="language-title">
        <h3 id="language-title">{tr("Language")}</h3>
        <div className="segment appearance-options" role="group" aria-labelledby="language-title">
          {(['en','zh-CN'] as const).map(value=>
            <button type="button" key={value} lang={value} disabled={busy} aria-pressed={value===language}
              className={value===language?'selected':''} onClick={()=>previewLanguage(value)}>
              {value==='en' ? 'English' : '简体中文'}
            </button>)}
        </div>
      </section>
      {window.meshwork.platform==='darwin' && <section className="notch-setting" aria-labelledby="notch-title">
        <div>
          <h3 id="notch-title"><label htmlFor="notch-enabled">{tr("Show notch panel")}</label></h3>
          <small className="muted" id="notch-help">{tr("Hover at the top center of the built-in display to see Today and write quick notes.")}</small>
        </div>
        <input id="notch-enabled" role="switch" type="checkbox" aria-describedby="notch-help"
          checked={notchEnabled} disabled={busy} onChange={e=>setNotchEnabled(e.target.checked)}/>
      </section>}
      <section className="library-settings" aria-labelledby="library-title">
        <h3 id="library-title">{tr("Document library")}</h3>
        <div ref={librarySettings}/>
      </section>
      {window.meshwork.platform === 'darwin' && <section aria-labelledby="apple-title">
        <h3 id="apple-title">{tr("Calendar & Reminders")}</h3>
        {appleKinds.map(kind => <AppleSourcePicker key={kind} kind={kind} selection={draft[kind]}
          change={ids => {
            setDraft(current => ({ ...current, [kind]: ids }))
            if (kind==='events' && !ids.includes(sync.calendar)) setSync({...sync,enabled:false,calendar:''})
          }} />)}
        {!!libraryRoot && <TaskCalendarSettings selection={draft.events} enabled={syncEnabled} calendar={sync.calendar}
          minutes={sync.minutes} change={(enabled,calendar,minutes)=>setSync({enabled,calendar,minutes,root:libraryRoot})}/>}
        <small className="muted">{tr("macOS requests full access. Changes you make in Meshwork are saved to the selected Apple calendar or list.")}</small>
      </section>}
      <section>
        <label className="checkbox-label">
          <input type="checkbox" checked={debugMode} disabled={busy} onChange={e=>setDebugMode(e.target.checked)}/>
          {tr("Debug mode")}
        </label>
        <small className="muted">{tr("Show the Inbox folder in the sidebar, note IDs and deletion details.")}</small>
      </section>
      <footer className="form-footer">
        {error && <p className="form-error" role="alert">{tr(error)}</p>}
        <button type="button" className="button secondary" disabled={busy} onClick={close}>{tr("Cancel")}</button>
        <button type="submit" className="button primary" disabled={busy || avatar.pending}>{busy ? tr("Saving…") : tr("Save changes")}</button>
      </footer>
    </form>
  </div>
}
