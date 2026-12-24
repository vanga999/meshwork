import meshworkLogo from '../../assets/meshwork.svg'
import { LanguageContext, savedLanguage, saveLanguage, type Language, useText } from './language.ts'
import { AppleSelections, loadAppleSelection, saveAppleSelection } from './apple-settings.tsx'
import type { PlannerPage, ItemSource } from '../shared/planner.ts'
import { saveAppearance, savedAppearance, type Appearance } from './appearance.ts'
import { Documents } from './documents.tsx'
import { Reading } from './reading.tsx'
import { BookOpen, Target, Sun, Moon, CalendarDays, ListChecks, NotebookText, Bot as BotIcon, ChevronRight, Folder, Inbox, Layers3, MessageCircle, Network, PanelLeftClose, PanelLeftOpen, Play, Plus, Settings, Terminal, Trash2, Users, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useState } from 'react'
import { defaultPersonalProfile, type PersonalProfile } from '../shared/personal-profile.ts'
import { agentDriverNames, agentIdSchema, canReviewTask, defaultAgentLabel, type AgentId, type Dashboard, type Project, type Task } from '../shared/workflow.ts'
import { ChatGroupDialog, ChatWorkspace } from './chat.tsx'
import { AgentConnectionEditor, AgentProfileEditor, BotEditor, DeleteProjectDialog, DeleteTaskDialog, errorMessage, ProjectEditor, TaskEditor } from './forms.tsx'
import { PersonalSettings, ProfileAvatar } from './personal-settings.tsx'
import { TaskProjects } from './task-projects.tsx'
import { TaskDetail, TaskInfoDialog } from './task.tsx'
import { WorkflowEditor } from './workflow-editor.tsx'

type Page = 'reading' | PlannerPage | 'targets' | 'documents' | 'tasks' | 'chat' | 'projects' | 'bots' | 'settings' | 'personal'
type Modal = { kind: 'delete-project'; project: Project } | { kind: 'bot' | 'project' | 'workflow'; id?: string } | { kind: 'task'; objective?: string; item?: ItemSource; projectId?: string } | { kind: 'task-info' | 'delete-task'; taskId: string } | { kind: 'agent-connection'; agent: AgentId } | { kind: 'agent-profile'; agent?: AgentId } | { kind: 'chat-group' }
type Filter = 'all' | 'active' | 'done'
const pageLabels: Record<Page, string> = { reading:'Reading', today: 'Today', inbox: 'Inbox', calendar: 'Calendar', targets: 'Targets', documents: 'Documents', tasks: 'Tasks', chat: 'Chat', projects: 'Projects', bots: 'Bots', settings: 'Agents', personal: 'Settings' }
const navItems = [
  { page: 'today', Icon: Sun }, { page: 'inbox', Icon: Inbox }, { page: 'calendar', Icon: CalendarDays },
  { page: 'targets', Icon: Target }, { page: 'documents', Icon: NotebookText }, { page:'reading',Icon:BookOpen },
  { page: 'tasks', Icon: ListChecks }, { page: 'chat', Icon: MessageCircle }, { page: 'projects', Icon: Folder }, { page: 'bots', Icon: BotIcon }, { page: 'settings', Icon: Terminal }] as const
const sidebarStorageKey = 'meshwork.sidebar-collapsed'
const filters = [{ value: 'all', label: 'All' }, { value: 'active', label: 'In progress' }, { value: 'done', label: 'Finished' }] as const
const active = (task: Task) => canReviewTask(task) || ['queued', 'running', 'waiting'].includes(task.status)

export function App() {
  const [language,setLanguage]=useState(savedLanguage)
  useLayoutEffect(()=>{document.documentElement.lang=language},[language])
  return <LanguageContext.Provider value={language}>
    <Workspace language={language} previewLanguage={setLanguage}/>
  </LanguageContext.Provider>
}

function Workspace({language,previewLanguage}:{language:Language;previewLanguage(language:Language):void}) {
  const tr=useText()
  const [librarySettings,setLibrarySettings] = useState<HTMLElement | null>(null)
  const [toolbar,setToolbar] = useState<HTMLDivElement | null>(null)
  const [sidebar,setSidebar] = useState<HTMLDivElement | null>(null)
  const [data, setData] = useState<Dashboard>({ bots: [], workflows: [], projects: [], tasks: [], defaultAgent: 'codex', agents: [] })
  const [page, setPage] = useState<Page>('today')
  const [previousPage, setPreviousPage] = useState<Page>('today')
  const [source, setSource] = useState<ItemSource>()
  const sourceItem = (task?: Task) => task?.trigger.kind === 'manual' ? task.trigger.item : undefined
  const [modal, setModal] = useState<Modal>()
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<string>()
  const [selectedChat, setSelectedChat] = useState<string>()
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [appleSelection, setAppleSelection] = useState(loadAppleSelection)
  const [libraryRoot,setLibraryRoot]=useState('')
  const [personalProfile, setPersonalProfile] = useState<PersonalProfile>()
  const [appearance, setAppearance] = useState(savedAppearance)
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const change = () => setSystemDark(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  const dark = appearance === 'dark' || (appearance === 'system' && systemDark)
  function changeAppearance(next: Appearance) {
    saveAppearance(next)
    setAppearance(next)
  }
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(sidebarStorageKey) === 'true')

  useEffect(() => {
    let alive = true
    let sequence = 0
    const refresh = async () => {
      const request = ++sequence
      try {
        const dashboard = await window.meshwork.load()
        if (alive && request === sequence) { setData(dashboard); setLoaded(true) }
      } catch (error) {
        if (alive && request === sequence) { setError(errorMessage(error)); setLoaded(true) }
      }
    }
    const unsubscribe = window.meshwork.subscribe(() => void refresh())
    void refresh()
    return () => { alive = false; unsubscribe() }
  }, [])

  // Never replace the base revision while the user is editing a profile.
  const editingProfile = page === 'personal'
  useEffect(() => {
    if (editingProfile && personalProfile && personalProfile.libraryProfile?.root === libraryRoot) return
    let alive = true
    const refresh = () => void window.meshwork.loadPersonalProfile().then(profile => {
      if (alive) setPersonalProfile(profile)
    }, error => {
      if (!alive) return
      setError(errorMessage(error))
      setPersonalProfile(defaultPersonalProfile)
    })
    refresh()
    if (!editingProfile) window.addEventListener('focus', refresh)
    const timer = !editingProfile ? window.setInterval(refresh,45000) : undefined
    return () => { alive = false; window.removeEventListener('focus',refresh); clearInterval(timer) }
  }, [libraryRoot,editingProfile])

  async function perform(action: () => Promise<unknown>) {
    setError('')
    try { await action() }
    catch (error) { setError(errorMessage(error)) }
  }

  const visible = data.tasks.filter((task) => filter === 'all' || (filter === 'active' ? active(task) : !active(task)))
  const current = visible.find((task) => task.id === selected) ?? visible[0]
  const noMatchingTasks = !current && filter !== 'all'
  const menuTask = modal?.kind === 'task-info' || modal?.kind === 'delete-task' ? data.tasks.find((task) => task.id === modal.taskId) : undefined
  const configuredAgent = modal?.kind === 'agent-connection' || modal?.kind === 'agent-profile' ? data.agents.find(({ id }) => id === modal.agent) : undefined
  const hasProjects = data.projects.length > 0
  const workflowsById = new Map(data.workflows.map((workflow) => [workflow.id, workflow]))
  const botsById = new Map(data.bots.map((bot) => [bot.id, bot]))
  const openTask = (projectId?: string) => {
    if (hasProjects) setModal({ kind: 'task', projectId })
    else setPage('projects')
  }
  const setProjectExpanded = (id: string, expanded: boolean) => {
    setExpandedProjects((previous) => ({ ...previous, [id]: expanded }))
  }
  function openPersonalSettings() {
    if (page === 'personal') return
    setPreviousPage(page)
    setPage('personal')
  }
  const modeLabel = dark ? tr("Switch to light mode") : tr("Switch to dark mode")
  const sidebarAction = sidebarCollapsed ? tr("Expand navigation") : tr("Collapse navigation")
  const { nickname, avatar } = personalProfile ?? defaultPersonalProfile

  return <div className={`app${sidebarCollapsed ? ' sidebar-collapsed' : ''}`} data-platform={window.meshwork.platform}>
    <aside className="sidebar" id="workspace-sidebar">
      <div className="brand" title="Meshwork"><img className="brand-icon" src={meshworkLogo} alt="" /><span className="sidebar-label">Meshwork</span></div>
      <div className="sidebar-scroll">
      <nav aria-label={tr("Workspace navigation")}>
        {navItems.map(({ page: target, Icon }) => <button key={target} data-page={target} className={page === target ? 'selected' : ''} aria-current={page === target ? 'page' : undefined} aria-label={tr(pageLabels[target])} title={sidebarCollapsed ? tr(pageLabels[target]) : undefined} onClick={() => { setSource(undefined); setPage(target) }}>
          <Icon size={18} /><span className="sidebar-label">{tr(pageLabels[target])}</span>
        </button>)}
      </nav>
      <div className="library-shortcuts" ref={setSidebar}/>
      </div>
      <div className="sidebar-footer">
        <button className="sidebar-profile" type="button" aria-current={page === 'personal' ? 'page' : undefined} aria-label={`${nickname}, ${tr("Personal settings")}`} title={`${nickname} · ${tr("Personal settings")}`} disabled={!personalProfile} onClick={openPersonalSettings}>
          <ProfileAvatar avatar={avatar} /><span className="sidebar-label sidebar-profile-name">{nickname}</span>
        </button>
        <button className="sidebar-appearance" type="button" title={modeLabel} aria-label={modeLabel}
          onClick={() => page === 'personal' ? setAppearance(dark ? 'light' : 'dark') : changeAppearance(dark ? 'light' : 'dark')}>
          {dark ? <Sun size={16}/> : <Moon size={16}/>}
        </button>
        {!sidebarCollapsed && <button className="sidebar-settings" type="button" title={tr("Personal settings")} aria-label={tr("Personal settings")}
          aria-current={page === 'personal' ? 'page' : undefined} disabled={!personalProfile} onClick={openPersonalSettings}>
          <Settings size={16}/>
        </button>}
      </div>
    </aside>

    <main className="main">
      <header className="topbar">
        <div className="topbar-heading">
          <button type="button" className="icon-button" aria-label={sidebarAction} title={sidebarAction} aria-controls="workspace-sidebar" aria-expanded={!sidebarCollapsed} onClick={() => {
            const next = !sidebarCollapsed
            setSidebarCollapsed(next)
            localStorage.setItem(sidebarStorageKey, String(next))
          }}>{sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>
          <div className="page-label">{tr(pageLabels[page])}</div>
        </div>
        <div className="workspace-tools" ref={setToolbar}/>
        {page === 'tasks' && <div className="actions">
          {sourceItem(current) && <button className="button secondary" onClick={() => {
            setSource(sourceItem(current)); setPage('inbox')
          }}><NotebookText size={16}/>{tr("Source item")}</button>}
          {hasProjects && <button className="button primary" onClick={() => openTask()}><Plus size={17} /> {tr("New task")}</button>}
        </div>}
        {page === 'chat' && <button className="button primary" type="button" disabled={data.bots.length < 2} title={data.bots.length < 2 ? tr("Create two bots to start a group chat.") : undefined} onClick={() => setModal({ kind: 'chat-group' })}><Users size={17} /> {tr("New group")}</button>}
        {page === 'projects' && <button className="button primary" onClick={() => setModal({ kind: 'project' })}><Plus size={17} /> {tr("New project")}</button>}
        {page === 'bots' && <div className="actions">
          <button className="button secondary" onClick={() => setModal({ kind: 'bot' })}><Plus size={17} /> {tr("New bot")}</button>
          <button className="button primary" onClick={() => setModal({ kind: 'workflow' })}><Plus size={17} /> {tr("New workflow")}</button>
        </div>}
        {page === 'settings' && <button className="button primary" type="button" onClick={() => setModal({ kind: 'agent-profile' })}><Plus size={17} /> {tr("Add agent")}</button>}
      </header>
      {error && <div className="error-banner" role="alert"><span>{error}</span><button className="icon-button" aria-label={tr("Dismiss error")} onClick={() => setError('')}><X size={17} /></button></div>}

      {libraryRoot && <Reading key={libraryRoot} root={libraryRoot} visible={page==='reading'} show={()=>setPage('reading')}/>}
      <AppleSelections value={appleSelection}>
        <Documents setLibraryRoot={setLibraryRoot} taskCalendar={personalProfile?.taskCalendar} bots={data.bots} openChat={id=>{setSelectedChat(id); setPage('chat')}} debugMode={personalProfile?.debugMode ?? false} targetsVisible={page === 'targets'} showTargets={() => setPage('targets')} slots={{toolbar,sidebar,librarySettings}} openInbox={item => { setSource(item); setPage('inbox') }} visible={page === 'documents'} hasProjects={hasProjects}
          planner={page === 'today' || page === 'calendar' || page === 'inbox' ? page : undefined}
          source={page === 'inbox' ? source : undefined} clearSource={() => setSource(undefined)}
          tasks={data.tasks} showDocuments={() => setPage('documents')}
          openTask={task => { setFilter('all'); setSelected(task.id); setProjectExpanded(task.project.id,true); setPage('tasks') }}
          delegate={(objective,item) => setModal({ kind: 'task', objective, item })} />
      </AppleSelections>
      {page === 'chat' && <ChatWorkspace bots={data.bots} profile={personalProfile ?? defaultPersonalProfile} loaded={loaded} selected={selectedChat} select={setSelectedChat} newBot={() => setModal({ kind: 'bot' })} />}

      {page === 'tasks' && <div className="task-layout">
        <section className="task-list" aria-label={tr("Tasks")}>
          <div className="segment" aria-label={tr("Filter tasks")}>{filters.map(({ value, label }) => <button key={value} className={value === filter ? 'selected' : ''} aria-pressed={value === filter} onClick={() => setFilter(value)}>{tr(label)}</button>)}</div>
          {hasProjects || data.tasks.length > 0 ? <TaskProjects projects={data.projects} tasks={data.tasks} visibleTasks={visible} current={current} expandedProjects={expandedProjects} setExpanded={setProjectExpanded} openTask={openTask}
            selectTask={setSelected} showInfo={(taskId) => setModal({ kind: 'task-info', taskId })} removeTask={(taskId) => setModal({ kind: 'delete-task', taskId })} /> : <p className="empty-list">{loaded ? tr("No projects to show.") : tr("Loading tasks…")}</p>}
        </section>
        <div className="task-pane">
          {current ? <TaskDetail key={current.id} task={current} perform={perform} /> : <div className="empty-state">
            <span className="empty-icon"><Layers3 size={28} strokeWidth={1.55} /></span>
            {noMatchingTasks ? <h1>{tr("No tasks match this filter")}</h1> : <>
              <h1>{hasProjects ? tr("Start a task") : tr("Set up a project")}</h1>
              <p>{hasProjects ? tr("Choose a project and describe what you want to accomplish.") : tr("Create a project with a workspace folder to start running tasks.")}</p>
              <button className="button primary" onClick={() => openTask()}>{hasProjects ? <Plus size={17} /> : <Folder size={17} />} {hasProjects ? tr("New task") : tr("Go to Projects")}</button>
            </>}
          </div>}
        </div>
      </div>}

      {page === 'projects' && <section className="content-page" aria-label={tr("Local projects")}>
        <h1>{tr("Local projects")}</h1>
        {data.projects.length === 0 && <p className="muted">{tr("Choose a workspace folder to run tasks with a coding agent.")}</p>}
        <div className="bot-grid">{data.projects.map((project) => <article className="bot-card" key={project.id}>
          <div className="bot-card-heading"><span className="bot-icon"><Folder size={19} /></span><h2>{project.name}</h2><span className="muted">v{project.version}</span></div>
          <p className="folder"><Folder size={15} /><code title={project.workspace}>{project.workspace}</code></p>
          <p className="folder"><Network size={15} /> {project.workflowId ? (workflowsById.get(project.workflowId)?.name ?? tr('Unavailable workflow')) : tr(defaultAgentLabel)}</p>
          <div className="actions">
            <button className="button secondary" onClick={() => setModal({ kind: 'project', id: project.id })}>{tr("Edit project")}</button>
            <button className="button primary" onClick={() => openTask(project.id)}><Play size={15} /> {tr("Run task")}</button>
            <button className="icon-button delete-project" title={tr("Delete project")} aria-label={tr("Delete project {}",project.name)}
              onClick={() => setModal({ kind: 'delete-project', project })}><Trash2 size={16} /></button>
          </div>
        </article>)}</div>
      </section>}

      {page === 'bots' && <div className="content-page bot-library">
        <section aria-labelledby="workflows-heading">
          <h1 id="workflows-heading">{tr("Local workflows")}</h1>
          {data.workflows.length === 0 ? <p className="muted">{tr("Create a workflow to reuse its Bot and human steps across projects.")}</p> : <div className="bot-grid">{data.workflows.map((workflow) => <article className="bot-card" key={workflow.id}>
            <div className="bot-card-heading"><span className="bot-icon"><Network size={19} /></span><h2>{workflow.name}</h2><span className="muted">v{workflow.version}</span></div>
            <ol className="bot-steps">{workflow.steps.map((step, index) => <li key={index}>
              {!workflow.graph && <span>{index + 1}</span>}<strong>{step.kind === 'human' ? step.role : step.kind === 'codex' ? tr(defaultAgentLabel) : (botsById.get(step.botId)?.name ?? tr('Unavailable bot'))}</strong>{step.kind === 'human' ? tr("Human decision") : tr("Coding agent")}
            </li>)}</ol>
            <div className="actions"><button className="button secondary" onClick={() => setModal({ kind: 'workflow', id: workflow.id })}>{tr("Edit workflow")}</button></div>
          </article>)}</div>}
        </section>
        <section aria-labelledby="bots-heading">
          <h1 id="bots-heading">{tr("Personal bots")}</h1>
          {data.bots.length === 0 ? <p className="muted">{tr("Create a bot to reuse its role and instructions in workflows.")}</p> : <div className="bot-grid">{data.bots.map((bot) => <article className="bot-card" key={bot.id}>
            <div className="bot-card-heading"><span className="bot-icon"><BotIcon size={19} /></span><h2>{bot.name}</h2><span className="muted">v{bot.version}</span></div>
            <p className="bot-description">{bot.instructions}</p>
            <p className="muted">{bot.access === 'read-only' ? tr("Read only") : tr("Workspace writes")}</p>
            <div className="actions"><button className="button secondary" onClick={() => setModal({ kind: 'bot', id: bot.id })}>{tr("Edit bot")}</button>
              <button className="button primary" onClick={() => { setSelectedChat(bot.id); setPage('chat') }}><MessageCircle size={15} /> {tr("Chat")}</button></div>
          </article>)}</div>}
        </section>
      </div>}

      {page === 'settings' && <section className="content-page agent-settings" aria-label={tr("Coding agents")}>
        <h1>{tr("Coding agents")}</h1>
        <label className="default-agent-setting">{tr("Default for tasks and chats")}<select value={data.defaultAgent} onChange={(event) => {
          const agent = agentIdSchema.parse(event.target.value)
          void perform(() => window.meshwork.setDefaultAgent(agent))
        }}>{data.agents.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
        {data.agents.map((settings) => {
          const { id, name, driver, builtIn } = settings
          return <article className="settings-card" key={id} aria-label={name}>
            <div className="bot-card-heading"><span className="bot-icon"><Terminal size={19} /></span><h2>{name}</h2>
              {!builtIn && <button className="button secondary" type="button" onClick={() => setModal({ kind: 'agent-profile', agent: id })}>{tr("Edit agent")}</button>}
            </div>
            {!builtIn && <p className="muted">{tr(agentDriverNames[driver])}</p>}
            <div className="agent-setting-row">
              <div><h3>{tr("Executable")}</h3><p className="runtime-path"><ChevronRight size={16} /><code>{settings.path || (loaded ? tr("Not found") : tr("Detecting…"))}</code></p>
                {settings.path && !settings.available && <p className="form-error">{tr("The configured executable is unavailable.")}</p>}
              </div>
              <div className="actions">
                <button className="button secondary" onClick={() => void perform(() => window.meshwork.chooseAgentExecutable(id))}>{tr("Choose executable")}</button>
                {driver !== 'command' && !settings.automatic && <button className="button secondary" onClick={() => void perform(() => window.meshwork.resetAgentExecutable(id))}>{tr("Use automatic detection")}</button>}
              </div>
            </div>
            <div className="agent-setting-row">
              <div><h3>{tr("Model connection")}</h3><p className="agent-connection-path muted">{settings.baseUrl || tr('Use the agent’s own connection')}</p>
                {(settings.model || settings.hasApiKey) && <p className="muted">{[settings.model, settings.hasApiKey && tr('API key saved')].filter(Boolean).join(' · ')}</p>}
              </div>
              <button className="button secondary" onClick={() => setModal({ kind: 'agent-connection', agent: id })}>{tr("Configure LLM")}</button>
            </div>
          </article>
        })}
      </section>}
      {page === 'personal' && personalProfile && <PersonalSettings key={personalProfile.libraryProfile?.root} libraryRoot={libraryRoot} language={language} previewLanguage={previewLanguage} librarySettings={setLibrarySettings} selection={appleSelection} profile={personalProfile} appearance={appearance} preview={setAppearance}
        close={() => setPage(previousPage)} save={async (profile, next, selection) => {
          setPersonalProfile(await window.meshwork.savePersonalProfile(profile))
          if (selection !== appleSelection) {
            saveAppleSelection(selection)
            setAppleSelection(selection)
          }
          saveLanguage(language)
          changeAppearance(next)
          setPage(current => current === 'personal' ? previousPage : current)
        }} />}
    </main>

    {modal?.kind === 'chat-group' && <ChatGroupDialog bots={data.bots} close={() => setModal(undefined)} save={async ({ name, botIds }) => {
      const chat = await window.meshwork.createChatGroup({ name, botIds })
      setSelectedChat(chat.id)
      setModal(undefined)
    }} />}
    {modal?.kind === 'bot' && <BotEditor bot={data.bots.find((bot) => bot.id === modal.id)} close={() => setModal(undefined)} save={async (input) => {
      await window.meshwork.saveBot(input, modal.id)
      setModal(undefined)
    }} />}
    {modal?.kind === 'workflow' && <WorkflowEditor workflow={data.workflows.find((workflow) => workflow.id === modal.id)} bots={data.bots} close={() => setModal(undefined)} save={async (input) => {
      await window.meshwork.saveWorkflow(input, modal.id)
      setModal(undefined)
    }} />}
    {modal?.kind === 'delete-project' && <DeleteProjectDialog project={modal.project} close={() => setModal(undefined)} remove={async () => {
      await window.meshwork.deleteProject(modal.project.id, modal.project.version)
      setModal(undefined)
    }} />}
    {modal?.kind === 'project' && <ProjectEditor project={data.projects.find((project) => project.id === modal.id)} workflows={data.workflows} close={() => setModal(undefined)} save={async (input) => {
      const project = await window.meshwork.saveProject(input, modal.id)
      if (project) setModal((current) => current === modal ? undefined : current)
    }} />}
    {modal?.kind === 'task' && <TaskEditor initialObjective={modal.objective} projects={data.projects} projectId={modal.projectId} defaultAgent={data.defaultAgent} agents={data.agents} close={() => setModal(undefined)} start={async (input) => {
      const task = await window.meshwork.startTask({ ...input, item: modal.item })
      setProjectExpanded(task.project.id, true)
      setSelected(task.id)
      setFilter('all')
      setModal(undefined)
      setPage('tasks')
    }} />}
    {modal?.kind === 'agent-profile' && <AgentProfileEditor settings={configuredAgent} close={() => setModal(undefined)} save={async (input) => {
      await window.meshwork.saveAgentProfile(input, modal.agent)
      setModal(undefined)
    }} />}
    {modal?.kind === 'agent-connection' && configuredAgent && <AgentConnectionEditor settings={configuredAgent} close={() => setModal(undefined)} save={async (input) => {
      await window.meshwork.saveAgentConnection(modal.agent, input)
      setModal(undefined)
    }} />}
    {modal?.kind === 'task-info' && menuTask && <TaskInfoDialog task={menuTask} close={() => setModal(undefined)} />}
    {modal?.kind === 'delete-task' && menuTask && <DeleteTaskDialog title={menuTask.trigger.objective.split('\n')[0]} running={menuTask.status === 'running'} close={() => setModal(undefined)} remove={async () => {
      await window.meshwork.deleteTask(menuTask.id)
      setModal(undefined)
    }} />}
  </div>
}
