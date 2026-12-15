import { ChatMarkdown } from './chat-markdown.ts'
import { useText } from './language.ts'
import { AtSign, FileText, Bot as BotIcon, MessageCircle, Pin, Reply, Search, Send, Settings, Square, Trash2, Users, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { noteText } from './note-summary.ts'
import { chatNoteContextLimit, chatMemberLimit, chatMessageLimit, type ChatGroupEditInput, type ChatListItem, type ChatMessage, type ChatThreadSnapshot } from '../shared/chat.ts'
import type { PersonalProfile } from '../shared/personal-profile.ts'
import type { Bot } from '../shared/workflow.ts'
import { AvatarPicker, useAvatarPicker } from './avatar-picker.tsx'
import { Modal, DialogForm, errorMessage } from './forms.tsx'
import { ProfileAvatar } from './personal-settings.tsx'

type Conversation = { id: string; name: string; group: boolean; botIds: string[]; updatedAt: string; latest?: ChatMessage; pinned?: boolean; avatar?: string | null }
const botName = (bots: Map<string, Bot>, id: string) => bots.get(id)?.name ?? 'Unavailable bot'

function chatTime(value: string,language:string) {
  const date = new Date(value)
  return date.toDateString() === new Date().toDateString() ? date.toLocaleTimeString(language,{hour:'numeric',minute:'2-digit'}) :
    date.toLocaleDateString(language,{month:'short',day:'numeric'})
}

function ChatAvatar({ group = false, id, small = false, avatar }: { group?: boolean; id: string; small?: boolean; avatar?: string | null }) {
  return <span className={`chat-avatar${small ? ' chat-avatar-small' : ''}`} data-color={group ? 'group' : parseInt(id[0], 16) % 3} aria-hidden="true">
    {avatar ? <img src={avatar} alt="" /> : group ? <Users size={small ? 15 : 19} /> : <BotIcon size={small ? 16 : 20} />}
  </span>
}

export function ChatGroupDialog({ bots, close, save, edit }: {
  bots: Bot[]; close(): void; save(input: ChatGroupEditInput): Promise<void>;
  edit?: { group: Conversation; profile: PersonalProfile; clearHistory(): Promise<void> };
}) {
  const tr=useText()
  const [name, setName] = useState(edit?.group.name ?? '')
  const [botIds, setBotIds] = useState(edit?.group.botIds ?? [])
  const [pinned, setPinned] = useState(edit?.group.pinned ?? false)
  const [confirmClear, setConfirmClear] = useState(false)
  const avatar = useAvatarPicker(edit?.group.avatar ?? null)

  if (edit && confirmClear) return <DialogForm key="clear" title={tr("Clear chat history?")} action={<><Trash2 size={15} /> {tr("Clear history")}</>}
    close={() => setConfirmClear(false)} submit={async () => { await edit.clearHistory(); close() }} destructive>
    <p className="delete-description">{tr("Permanently delete all messages in")} <strong>{edit.group.name}</strong>{tr('? This also stops any discussion in progress.')}</p>
  </DialogForm>

  return <DialogForm key="settings" title={edit ? tr("Group settings") : tr("New group chat")} action={edit ? tr("Save changes") : tr("Create group")}
    close={close} submitDisabled={!name.trim() || (!edit && botIds.length < 2) || avatar.pending}
    submit={() => save({ name, botIds, pinned, ...(edit && { avatar: avatar.value() }) })}>
    <label>{tr("Group name")}<input value={name} required maxLength={100} autoFocus onChange={(event) => setName(event.target.value)} /></label>
    {edit && <section className="chat-group-avatar-editor" aria-labelledby="chat-group-avatar-heading">
      <h3 id="chat-group-avatar-heading">{tr("Group avatar")}</h3>
      <AvatarPicker picker={avatar} fileLabel={tr("Group avatar image")} preview={<ChatAvatar id={edit.group.id} group avatar={avatar.avatar} />} />
    </section>}
    {edit && <label className="checkbox-label"><input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} /> {tr("Pin conversation")}</label>}
    <fieldset className="chat-group-bots">
      <legend>{edit ? tr("Group members") : tr("Choose at least two bots")}</legend>
      <div>{edit && <div className="chat-group-account"><ProfileAvatar avatar={edit.profile.avatar} /><strong>{edit.profile.nickname}</strong><small>{tr("You")}</small></div>}
      {bots.map((bot) => <label className="chat-group-bot" key={bot.id}>
        <input type="checkbox" checked={botIds.includes(bot.id)} disabled={!botIds.includes(bot.id) && botIds.length >= chatMemberLimit} onChange={(event) => {
          const checked = event.target.checked
          setBotIds((previous) => checked ? [...previous, bot.id] : previous.filter((id) => id !== bot.id))
        }} />
        <ChatAvatar id={bot.id} small />
        <span><strong>{bot.name}</strong><small title={bot.instructions}>{bot.instructions}</small></span>
      </label>)}</div>
    </fieldset>
    {edit && <div className="chat-group-history"><button type="button" className="button secondary" onClick={() => setConfirmClear(true)}><Trash2 size={15} /> {tr("Clear chat history")}</button></div>}
  </DialogForm>
}

function chatChoices(items:ChatListItem[],bots:Bot[]) {
  const directs = new Map(items.flatMap((item) => item.conversation.kind === 'direct' ? [[item.conversation.botId, item] as const] : []))
  const conversations: Conversation[] = [
    ...items.flatMap(({ conversation, latest }) => conversation.kind === 'group' ? [{
      id: conversation.id, name: conversation.name, group: true, botIds: conversation.botIds,
      updatedAt: conversation.updatedAt, latest, pinned: conversation.pinned, avatar: conversation.avatar,
    }] : []),
    ...bots.map((bot) => ({
      id: bot.id, name: bot.name, group: false, botIds: [bot.id],
      updatedAt: directs.get(bot.id)?.conversation.updatedAt ?? '', latest: directs.get(bot.id)?.latest,
    })),
  ]
  conversations.sort((left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) || right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name))
  return conversations
}

export function ShareNoteDialog({bots,title,body,close,sent}:{
  bots:Bot[]; title:string; body:string; close():void; sent(id:string):void
}) {
  const tr=useText()
  const [items,setItems]=useState<ChatListItem[]>()
  const [error,setError]=useState('')
  const [target,setTarget]=useState<Conversation>()
  const [query,setQuery]=useState('')
  const [message,setMessage]=useState('')
  useEffect(()=>{
    void window.meshwork.listChats().then(setItems).catch(e=>setError(errorMessage(e)))
  },[])
  if (!target) {
    const choices=chatChoices(items??[],bots)
    const visible=choices.filter(chat=>chat.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    return <Modal title={tr('Forward to chat')} className="forward-dialog" close={close}>
      <div className="forward-picker">
        <div className="chat-search"><Search size={15}/>
          <input autoFocus type="search" aria-label={tr('Search conversations')} placeholder={tr('Search conversations')}
            value={query} onChange={event=>setQuery(event.target.value)}/>
        </div>
        {error ? <p role="alert" className="form-error">{error}</p>
          : !items ? <small>{tr('Loading conversations…')}</small>
          : !choices.length ? <small>{tr('Create a bot to start a conversation.')}</small>
          : !visible.length ? <small>{tr('No matching conversations.')}</small>
          : <div className="forward-choices" aria-label={tr('Conversations')}>
            {visible.map(chat=><button type="button" key={chat.id} onClick={()=>setTarget(chat)}>
              <ChatAvatar small id={chat.id} group={chat.group} avatar={chat.avatar}/>
              <strong>{chat.name}</strong><small>{chat.group?tr('Group chat'):tr('Direct message')}</small>
            </button>)}
          </div>}
      </div>
    </Modal>
  }
  const text=noteText(body)
  return <DialogForm title={tr('Send to')} className="forward-dialog" action={tr('Send')} close={close}
    submit={async()=>{
      await window.meshwork.sendChatMessage(target.id,{text:message.trim() || tr('Shared note · {}',title),mentions:[],note:{title,body:text}})
      sent(target.id)
    }}>
    <div className="forward-recipient">
      <ChatAvatar small id={target.id} group={target.group} avatar={target.avatar}/>
      <strong>{target.name}</strong>
      <button type="button" onClick={()=>setTarget(undefined)}>{tr('Change conversation')}</button>
    </div>
    <div className="share-note-title"><FileText size={18}/><strong>{title}</strong></div>
    <label>{tr('Message (optional)')}<textarea autoFocus rows={3} maxLength={chatMessageLimit} value={message} onChange={e=>setMessage(e.target.value)}/></label>
    <small className="muted">{tr('Sends a text snapshot to the conversation and its bots. Later edits and drawing files are excluded.')}</small>
    {text.length>chatNoteContextLimit && <small>{tr('The chat keeps the full text. Bots receive the first 32,000 characters.')}</small>}
  </DialogForm>
}

export function ChatWorkspace({ bots, profile, selected, select, loaded, newBot }: {
  bots: Bot[]; profile: PersonalProfile; selected?: string; select(id: string): void; loaded: boolean; newBot(): void;
}) {
  const tr=useText()
  const [items, setItems] = useState<ChatListItem[]>([])
  const [listLoaded, setListLoaded] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  useEffect(() => {
    let alive = true
    let sequence = 0
    const refresh = async () => {
      const request = ++sequence
      try {
        const result = await window.meshwork.listChats()
        if (alive && request === sequence) { setItems(result); setListLoaded(true); setError('') }
      } catch (error) {
        if (alive && request === sequence) { setError(errorMessage(error)); setListLoaded(true) }
      }
    }
    const unsubscribe = window.meshwork.subscribeToChat(() => void refresh())
    void refresh()
    return () => { alive = false; unsubscribe() }
  }, [])

  const botsById = new Map(bots.map((bot) => [bot.id, bot]))
  const conversations = chatChoices(items,bots)
  const current = selected ? conversations.find(({ id }) => id === selected) : listLoaded ? conversations[0] : undefined
  const visible = conversations.filter(({ name }) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  const currentId = current?.id
  useEffect(() => { if (!selected && currentId) select(currentId) }, [currentId, selected, select])

  return <div className="chat-layout">
    <section className="chat-list" aria-label={tr("Conversations")}>
      <div className="chat-list-header">
        <h2>{tr("Conversations")}</h2>
        <label className="chat-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label={tr("Search conversations")} placeholder={tr("Search conversations")} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      </div>
      {error && <p className="chat-list-empty form-error" role="alert">{error}</p>}
      <ul className="chat-conversations">{visible.map(({ id, name, group, botIds, latest, pinned, avatar }) => <li key={id}>
        <button type="button" className="chat-conversation" aria-current={current?.id === id || undefined} onClick={() => select(id)}>
          <ChatAvatar group={group} id={id} avatar={avatar} />
          <span className="chat-conversation-info">
            <span className="chat-conversation-title"><strong>{name}</strong>{pinned && <span className="chat-pin" title={tr("Pinned")} aria-label={tr("Pinned")}><Pin size={12} aria-hidden="true" /></span>}{latest && <time dateTime={latest.createdAt}>{chatTime(latest.createdAt,tr.language)}</time>}</span>
            <span className="chat-conversation-preview">{latest ? <>{latest.sender === 'user' ? tr("You:")+' ' : group ? `${botName(botsById, latest.botId)}: ` : ''}{latest.text}</> : group ? tr('You and {} bots',botIds.length) : tr("Direct message")}</span>
          </span>
        </button>
      </li>)}</ul>
      {!visible.length && <p className="chat-list-empty muted">{search ? tr("No matching conversations.") : loaded && listLoaded ? tr("No conversations yet.") : tr("Loading conversations…")}</p>}
    </section>
    {current ? <ChatThread key={current.id} conversation={current} bots={botsById} profile={profile} /> : <section className="chat-empty">
      <span className="empty-icon"><MessageCircle size={28} strokeWidth={1.55} /></span>
      <h1>{loaded && listLoaded && !conversations.length ? tr("Start a conversation") : tr("Chat")}</h1>
      {loaded && listLoaded && !conversations.length && <><p>{tr("Create a bot to start chatting.")}</p><button type="button" className="button primary" onClick={newBot}>{tr("New bot")}</button></>}
    </section>}
  </div>
}

function ChatThread({ conversation, bots, profile }: { conversation: Conversation; bots: Map<string, Bot>; profile: PersonalProfile }) {
  const tr=useText()
  const [{ messages, discussion, discussionError }, setThread] = useState<ChatThreadSnapshot>({ messages: [] })
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [stopError, setStopError] = useState('')
  const [stopping, setStopping] = useState<string>()
  const [stopped, setStopped] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [quoteId, setQuoteId] = useState<string>()
  const history = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)
  const { id, name, group, botIds, avatar } = conversation
  const messagesById = new Map(messages.map((message) => [message.id, message]))
  const quote = quoteId ? messagesById.get(quoteId) : undefined
  const members = botIds.flatMap((id) => { const bot = bots.get(id); return bot ? [bot] : [] })
  const author = (message: ChatMessage) => message.sender === 'user' ? tr("You") : botName(bots, message.botId)

  useEffect(() => {
    let alive = true
    let sequence = 0
    const refresh = async () => {
      const request = ++sequence
      try {
        const result = await window.meshwork.loadChat(id)
        if (alive && request === sequence) { setThread(result); setLoaded(true); setError('') }
      } catch (error) {
        if (alive && request === sequence) { setError(errorMessage(error)); setLoaded(true) }
      }
    }
    const unsubscribe = window.meshwork.subscribeToChat((changed) => { if (changed === id) void refresh() })
    void refresh()
    return () => { alive = false; unsubscribe() }
  }, [id])

  useLayoutEffect(() => {
    if (follow.current && history.current) history.current.scrollTop = history.current.scrollHeight
  }, [messages])

  async function stopDiscussion() {
    if (!discussion || stopping === discussion.id) return
    setStopping(discussion.id)
    setStopError('')
    try {
      if (await window.meshwork.stopChatDiscussion(id, discussion.id)) setStopped(discussion.id)
    } catch (error) {
      setStopError(errorMessage(error))
    } finally {
      setStopping((current) => current === discussion.id ? undefined : current)
    }
  }

  const memberNames = group ? [tr("You"), ...botIds.map((id) => botName(bots, id))].join(' · ') : tr("Direct message")
  const latestUserId = messages.findLast((message) => message.sender === 'user')?.id
  const discussionStatus = discussion
    ? discussion.speakerId ? tr('{} is replying…',botName(bots, discussion.speakerId)) : tr("Bots are discussing…")
    : stopped && stopped === latestUserId ? tr("Discussion stopped") : ''
  return <section className="chat-thread" aria-label={name}>
    <header className="chat-thread-heading">
      <ChatAvatar group={group} id={id} avatar={avatar} />
      <div className="chat-thread-name"><h1>{name}</h1><p title={memberNames}>{memberNames}</p></div>
      {group && <div className="chat-discussion-controls">
        <span role="status" title={discussionStatus}>{discussionStatus}</span>
        {discussion && <button className="button secondary chat-stop" type="button" aria-label={tr("Stop discussion")} disabled={stopping === discussion.id} onClick={() => void stopDiscussion()}><Square size={13} fill="currentColor" aria-hidden="true" /> {tr("Stop")}</button>}
        <button type="button" className="icon-button chat-group-settings" aria-label={tr("Group settings")} title={tr("Group settings")} onClick={() => setEditing(true)}><Settings size={18} /></button>
      </div>}
    </header>
    <div className="chat-history" ref={history} role="log" aria-label={tr("Chat messages")} onScroll={(event) => {
      const node = event.currentTarget
      follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 56
    }}>
      {error && <p className="form-error" role="alert">{error}</p>}
      {stopError && <p className="form-error" role="alert">{stopError}</p>}
      {!messages.length && !error && <div className="chat-start">
        <ChatAvatar group={group} id={id} avatar={avatar} />
        <h2>{loaded ? name : tr("Loading messages…")}</h2>
        {loaded && <p>{!group ? tr('Send a message to {}.',name) : members.length ? tr("Send a message to start a discussion. Use @ to invite a bot to speak first.") : tr("Add bots in group settings to start a discussion.")}</p>}
      </div>}
      <div className="chat-message-list">{messages.map((message) => {
        const mine = message.sender === 'user'
        const cited = mine && message.quoteId ? messagesById.get(message.quoteId) : undefined
        const posted = mine || message.status === 'completed'
        return <article className={`chat-message${mine ? ' chat-message-mine' : ''}`} id={`chat-message-${message.id}`} tabIndex={-1} key={message.id}>
          {mine ? <ProfileAvatar avatar={profile.avatar} /> : <ChatAvatar id={message.botId} small />}
          <div className="chat-message-content">
            <div className="chat-message-meta"><strong>{author(message)}</strong><time dateTime={message.createdAt}>{chatTime(message.createdAt,tr.language)}</time>
              {posted && <button type="button" className="icon-button chat-quote-action" aria-label={tr('Quote message from {}',author(message))} title={tr("Quote message")} onClick={() => {
                setQuoteId(message.id)
                input.current?.focus()
              }}><Reply size={15} /></button>}
            </div>
            <div className="chat-bubble">
              {cited && <button className="chat-quote" type="button" onClick={() => {
                const source = document.getElementById(`chat-message-${cited.id}`)
                source?.focus({ preventScroll: true })
                source?.scrollIntoView({ block: 'nearest' })
              }}><strong>{author(cited)}</strong><span>{cited.text}</span></button>}
              {mine && message.mentions.length > 0 && <div className="chat-mentions">{message.mentions.map((id) => <span key={id}>@{botName(bots, id)}</span>)}</div>}
              {mine && message.note && <details className="chat-shared-note">
                <summary><FileText size={16}/>{message.note.title}</summary>
                <div>{message.note.body}</div>
              </details>}
              {mine ? <p className="chat-message-text">{message.text}</p>
                : posted ? <ChatMarkdown text={message.text}/> : message.status === 'pending'
                ? <p className="chat-reply-status"><span aria-hidden="true" />{tr("Writing a reply…")}</p>
                : <p className="chat-reply-error">{message.error || tr('Could not get a reply.')}</p>}
            </div>
          </div>
        </article>
      })}</div>
      {discussionError && <p className="chat-discussion-error form-error" role="alert">{discussionError}</p>}
    </div>
    <ChatComposer input={input} group={group} members={members} name={name} quote={quote && { id: quote.id, label: author(quote), text: quote.text }} clearQuote={() => setQuoteId(undefined)}
      send={async (text, mentions, quoted) => {
        follow.current = true
        setStopError('')
        await window.meshwork.sendChatMessage(id, { text, mentions, quoteId: quoted })
        setQuoteId((current) => current === quoted ? undefined : current)
      }} />
    {editing && group && <ChatGroupDialog bots={[...bots.values()]} close={() => setEditing(false)}
      edit={{ group: conversation, profile, clearHistory: () => window.meshwork.clearChatGroupHistory(id) }}
      save={async (input) => { await window.meshwork.updateChatGroup(id, input); setEditing(false) }} />}
  </section>
}

type MentionPicker = { query: string; range?: { start: number; end: number } }

function ChatComposer({ input, group, members, name, quote, clearQuote, send }: {
  input: React.RefObject<HTMLTextAreaElement | null>; group: boolean; members: Bot[]; name: string;
  quote?: { id: string; label: string; text: string }; clearQuote(): void;
  send(text: string, mentions: string[], quoteId?: string): Promise<void>;
}) {
  const tr=useText()
  const [text, setText] = useState('')
  const [mentions, setMentions] = useState<string[]>([])
  const [picker, setPicker] = useState<MentionPicker>()
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const candidates = picker ? members.filter((bot) => !mentions.includes(bot.id) && bot.name.toLocaleLowerCase().includes(picker.query.trim().toLocaleLowerCase())) : []

  useEffect(() => {
    setMentions((previous) => {
      const valid = previous.filter((id) => members.some((bot) => bot.id === id))
      return valid.length === previous.length ? previous : valid
    })
  }, [members])

  function updatePicker(value: string, caret: number) {
    if (!group) return
    const match = /(?:^|\s)@([^@\r\n]{0,100})$/u.exec(value.slice(0, caret))
    setPicker(match ? { query: match[1], range: { start: caret - match[1].length - 1, end: caret } } : undefined)
    setActive(0)
  }

  function mention(id: string) {
    setMentions((previous) => [...previous, id])
    const range = picker?.range
    setPicker(undefined)
    if (range) {
      setText(text.slice(0, range.start) + text.slice(range.end))
      requestAnimationFrame(() => input.current?.setSelectionRange(range.start, range.start))
    }
    input.current?.focus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !text.trim()) return
    setBusy(true)
    setError('')
    setPicker(undefined)
    try {
      await send(text, mentions, quote?.id)
      setText('')
      setMentions([])
      input.current?.focus()
    } catch (error) {
      setError(errorMessage(error))
    } finally { setBusy(false) }
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (picker && event.key === 'Escape') { event.preventDefault(); setPicker(undefined); return }
    if (candidates.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + candidates.length) % candidates.length
      setActive(next)
      document.getElementById(`chat-mention-${candidates[next].id}`)?.scrollIntoView({ block: 'nearest' })
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      const candidate = candidates[active]
      if (candidate) mention(candidate.id)
      else event.currentTarget.form?.requestSubmit()
    }
  }

  return <form className="chat-composer" onSubmit={submit} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setPicker(undefined)
  }}>
    {quote && <div className="chat-quote-draft">
      <Reply size={16} aria-hidden="true" /><div className="chat-quote"><strong>{quote.label}</strong><span>{quote.text}</span></div>
      <button type="button" className="icon-button" aria-label={tr("Remove quote")} disabled={busy} onClick={clearQuote}><X size={17} /></button>
    </div>}
    <div className="chat-input-box">
      {mentions.length > 0 && <div className="chat-mentions chat-mention-chips">{mentions.map((id) => {
        const name = members.find((bot) => bot.id === id)?.name ?? 'Unavailable bot'
        return <button key={id} type="button" aria-label={tr('Remove mention of {}',name)} disabled={busy} onClick={() => setMentions((previous) => previous.filter((botId) => botId !== id))}>@{name}<X size={13} /></button>
      })}</div>}
      {picker && <div className="chat-mention-picker" aria-label={tr("Mention a bot")}>
        {candidates.length > 0 ? <div id="chat-mention-list" role="listbox" aria-label={tr("Bots in this group")}>
          {candidates.map((bot, index) => <button type="button" role="option" id={`chat-mention-${bot.id}`} aria-selected={index === active} key={bot.id}
            onMouseDown={(event) => event.preventDefault()} onClick={() => mention(bot.id)}>
            <ChatAvatar id={bot.id} small /><span><strong>{bot.name}</strong><small title={bot.instructions}>{bot.instructions}</small></span>
          </button>)}
        </div> : <p className="muted">{tr("No matching bots.")}</p>}
      </div>}
      <textarea ref={input} aria-label={tr("Message")} rows={2} maxLength={chatMessageLimit} value={text} readOnly={busy}
        placeholder={group ? tr("Message the group…") : tr('Message {}…',name)}
        aria-controls={candidates.length ? 'chat-mention-list' : undefined}
        aria-activedescendant={candidates[active] ? `chat-mention-${candidates[active].id}` : undefined}
        onChange={(event) => { setText(event.target.value); updatePicker(event.target.value, event.target.selectionStart) }} onKeyDown={keyDown} />
      <div className="chat-composer-actions">
        {group && <button type="button" className="icon-button" title={tr("Mention a bot")} aria-label={tr("Mention a bot")} aria-expanded={Boolean(picker)} disabled={busy || mentions.length >= members.length} onClick={() => {
          setPicker(picker ? undefined : { query: '' })
          setActive(0)
          input.current?.focus()
        }}><AtSign size={18} /></button>}
        <button type="submit" className="button primary chat-send" disabled={busy || !text.trim()}><Send size={15} /> {tr("Send")}</button>
      </div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>
}
