import { useText } from './language.ts'
import { FolderOpen, Play, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { agentDriverNames, agentDriverSchema, agentIdSchema, defaultAgentLabel, type AgentConnectionInput, type AgentId, type AgentProfileInput, type AgentSettings, type Bot, type BotInput, type Project, type ProjectInput, type TaskInput, type Workflow } from '../shared/workflow.ts'

export function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

export function Modal({ title, toolbar, children, close, className }: { title: ReactNode; toolbar?: ReactNode; children: ReactNode; close(): void; className?: string }) {
  const tr=useText()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={className} aria-labelledby="modal-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <header className="modal-heading">
      {toolbar ?? <h2 id="modal-title">{title}</h2>}
      <button className="icon-button" type="button" onClick={close} aria-label={tr("Close")}><X size={19} /></button>
    </header>
    {toolbar && <div id="modal-title" className="modal-title-row">{title}</div>}
    {children}
  </dialog>
}

export function DialogForm({ title, action, close, submit, children, destructive = false, submitDisabled = false, className }: { title: string; action: ReactNode; close(): void; submit(): Promise<void>; children: ReactNode; destructive?: boolean; submitDisabled?: boolean; className?: string }) {
  const tr=useText()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || submitDisabled) return
    setBusy(true)
    setError('')
    try { await submit() }
    catch (error) { setError(errorMessage(error)) }
    finally { setBusy(false) }
  }

  return <Modal title={title} className={className} close={() => { if (!destructive || !busy) close() }}>
    <form className="form" onSubmit={handleSubmit}>
      {children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="form-footer"><button type="button" className="button secondary" onClick={close} disabled={destructive && busy} autoFocus={destructive}>{tr("Cancel")}</button><button type="submit" className={`button ${destructive ? 'danger' : 'primary'}`} disabled={busy || submitDisabled}>{action}</button></footer>
    </form>
  </Modal>
}

export function DeleteProjectDialog({ project, close, remove }: { project: Project; close(): void; remove(): Promise<void> }) {
  const tr=useText()
  return <DialogForm title={tr("Delete project?")} action={<><Trash2 size={15} /> {tr("Delete project")}</>} close={close} submit={remove} destructive>
    <p className="delete-description"><strong>{project.name}</strong><br/><code>{project.workspace}</code></p>
    <p>{tr("Only the project configuration will be deleted. Local files, workflows and task history will be kept. Active tasks will continue.")}</p>
  </DialogForm>
}

export function DeleteTaskDialog({ title, running, close, remove }: { title: string; running: boolean; close(): void; remove(): Promise<void> }) {
  const tr=useText()
  return <DialogForm title={tr("Delete task?")} action={<><Trash2 size={15} /> {tr("Delete task")}</>} close={close} submit={remove} destructive>
    <p className="delete-description">{running ? tr("Stop the current run and permanently delete") : tr("Permanently delete")} <strong>{title}</strong> {tr("and its task history?")}</p>
  </DialogForm>
}

export function BotEditor({ bot, close, save }: { bot?: Bot; close(): void; save(input: BotInput): Promise<void> }) {
  const tr=useText()
  const [name, setName] = useState(bot?.name ?? '')
  const [instructions, setInstructions] = useState(bot?.instructions ?? '')
  const [access, setAccess] = useState<BotInput['access']>(bot?.access ?? 'read-only')

  return <DialogForm title={bot ? tr("Edit bot") : tr("New bot")} action={tr("Save bot")} close={close} submit={() => save({ name, instructions, access })}>
    <label>{tr("Bot name")}<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} placeholder={tr("Code reviewer")} /></label>
    <label>{tr("Responsibilities")}<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} required maxLength={12000} rows={5} placeholder={tr("Describe this bot's role and the result it should return.")} /></label>
    <label>{tr("Workspace access")}<select value={access} onChange={(event) => setAccess(event.target.value === 'workspace-write' ? 'workspace-write' : 'read-only')}><option value="read-only">{tr("Read only")}</option><option value="workspace-write">{tr("Allow workspace writes")}</option></select></label>
  </DialogForm>
}

export function ProjectEditor({ project, workflows, close, save }: { project?: Project; workflows: Workflow[]; close(): void; save(input: ProjectInput): Promise<void> }) {
  const tr=useText()
  const [name, setName] = useState(project?.name ?? '')
  const [workspace, setWorkspace] = useState(project?.workspace ?? '')
  const [workflowId, setWorkflowId] = useState(project?.workflowId ?? '')
  const [folderError, setFolderError] = useState('')

  return <DialogForm title={project ? tr("Edit project") : tr("New project")} action={tr("Save project")} close={close} submit={() => save({ name, workspace, workflowId: workflowId || undefined })}>
    <label>{tr("Project name")}<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} placeholder={tr("Project name")} /></label>
    <label>{tr("Workspace folder")}
      <span className="input-group">
        <input value={workspace} onChange={(event) => setWorkspace(event.target.value)} required placeholder="/path/to/workspace" />
        <button className="button secondary" type="button" onClick={() => {
          setFolderError('')
          void window.meshwork.chooseWorkspace().then((selected) => { if (selected) setWorkspace(selected) }, (error) => setFolderError(errorMessage(error)))
        }}><FolderOpen size={16} /> {tr("Browse")}</button>
      </span>
    </label>
    {folderError && <p className="form-error" role="alert">{folderError}</p>}
    <label>{tr("Workflow")}<select value={workflowId} onChange={(event) => setWorkflowId(event.target.value)}>
      <option value="">{tr(defaultAgentLabel)}</option>
      {workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}
    </select></label>
  </DialogForm>
}

export function TaskEditor({ initialObjective, projects, projectId, defaultAgent, agents, close, start }: { initialObjective?: string; projects: Project[]; projectId?: string; defaultAgent: AgentId; agents: AgentSettings[]; close(): void; start(input: TaskInput): Promise<void> }) {
  const tr=useText()
  const [selected, setSelected] = useState(projectId ?? projects[0]?.id ?? '')
  const [agent, setAgent] = useState(defaultAgent)
  const [objective, setObjective] = useState(initialObjective ?? '')
  return <DialogForm title={tr("New task")} action={<><Play size={16} /> {tr("Start task")}</>} close={close} submit={() => start({ projectId: selected, objective, agent })}>
    <label>{tr("Project")}<select value={selected} required onChange={(event) => setSelected(event.target.value)}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
    <label>{tr("Coding agent")}<select value={agent} onChange={(event) => setAgent(agentIdSchema.parse(event.target.value))}>{agents.map(({ id, name, available }) => <option key={id} value={id}>{name}{available ? '' : tr(' (executable not found)')}</option>)}</select></label>
    <label>{tr("Task objective")}<textarea rows={5} value={objective} required maxLength={20000} placeholder={tr("What should be accomplished, and how will you accept the result?")} onChange={(event) => setObjective(event.target.value)} /></label>
  </DialogForm>
}

export function AgentConnectionEditor({ settings, close, save }: { settings: AgentSettings; close(): void; save(input: AgentConnectionInput): Promise<void> }) {
  const tr=useText()
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl)
  const [model, setModel] = useState(settings.model)
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const custom = !!baseUrl.trim()

  return <DialogForm title={`${settings.name} ${tr("model connection")}`} action={tr("Save connection")} close={close} submit={() => save({
    baseUrl, model, apiKey: clearKey ? '' : apiKey.trim() || undefined,
  })}>
    <label>{tr("Base URL")}<input type="url" value={baseUrl} maxLength={4096} onChange={(event) => setBaseUrl(event.target.value)} placeholder={settings.driver === 'claude' ? 'https://gateway.example.com' : 'https://gateway.example.com/v1'} /></label>
    <p className="muted">{settings.driver === 'claude' ? tr("Use an Anthropic Messages API base URL.") : settings.driver === 'codex' ? tr("Use a Responses API base URL.") : tr("The command receives a local endpoint URL and a bearer token in its JSON input.")} {tr("Leave blank to use the agent’s own connection.")}</p>
    <label>{tr("Model")}<input value={model} required={custom} maxLength={200} onChange={(event) => setModel(event.target.value)} placeholder={tr("Agent default")} /></label>
    {custom && <>
      <label>{tr("API key")}<input type="password" autoComplete="off" value={apiKey} disabled={clearKey} maxLength={4096} onChange={(event) => setApiKey(event.target.value)} placeholder={settings.hasApiKey ? tr("Saved key hidden") : tr("Optional")} /></label>
      {settings.hasApiKey && <label className="checkbox-label"><input type="checkbox" checked={clearKey} onChange={(event) => setClearKey(event.target.checked)} /> {tr("Remove saved API key")}</label>}
    </>}
  </DialogForm>
}

export function AgentProfileEditor({ settings, close, save }: { settings?: AgentSettings; close(): void; save(input: AgentProfileInput): Promise<void> }) {
  const tr=useText()
  const [name, setName] = useState(settings?.name ?? '')
  const [driver, setDriver] = useState(settings?.driver ?? 'command')
  const [path, setPath] = useState(settings?.automatic ? '' : settings?.path ?? '')
  const [args, setArgs] = useState(settings?.args.join('\n') ?? '')
  const [fileError, setFileError] = useState('')

  return <DialogForm title={settings ? tr("Edit agent") : tr("Add coding agent")} action={settings ? tr("Save agent") : tr("Add agent")} close={close} submit={() => save({
    name, driver, path, args: driver === 'command' ? args.split(/\r?\n/).filter(Boolean) : [],
  })}>
    <label>{tr("Agent name")}<input value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} placeholder={tr("Local coding agent")} /></label>
    <label>{tr("Adapter")}<select value={driver} disabled={!!settings} onChange={(event) => setDriver(agentDriverSchema.parse(event.target.value))}>
      {agentDriverSchema.options.map((id) => <option key={id} value={id}>{tr(agentDriverNames[id])}</option>)}
    </select></label>
    <label>{tr("Executable")}
      <span className="input-group">
        <input value={path} maxLength={4096} required={driver === 'command'} onChange={(event) => setPath(event.target.value)} placeholder={driver === 'command' ? '/path/to/agent' : tr("Detect automatically")} />
        <button className="button secondary" type="button" onClick={() => {
          setFileError('')
          void window.meshwork.chooseAgentExecutable().then((selected) => { if (selected) setPath(selected) }, (error) => setFileError(errorMessage(error)))
        }}><FolderOpen size={16} /> {tr("Browse")}</button>
      </span>
    </label>
    {fileError && <p className="form-error" role="alert">{fileError}</p>}
    {driver === 'command' && <>
      <label>{tr("Arguments")}<textarea value={args} rows={3} onChange={(event) => setArgs(event.target.value)} placeholder={tr("One argument per line")} /></label>
      <p className="muted">{tr("This executable exchanges JSON over stdin and stdout. It runs with your account’s permissions and must enforce the requested workspace access.")}</p>
    </>}
  </DialogForm>
}
