import { trashBook,listBooks,readBook,saveBook } from '../runtime/books.ts'
import { updateRss } from '../runtime/rss.ts'
import { fetchReading } from '../runtime/reading.ts'
import { exportNotePdf } from './export-note.ts'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { recordTaskRemoval, syncTaskCalendar } from '../runtime/task-calendar.ts'
import { queryApple, writeApple } from '../runtime/apple.ts'
import { saveTarget, trashSubtarget } from '../runtime/targets.ts'
import { isStandalone } from '../shared/library.ts'
import { saveShortcuts, readNoteImage, saveNoteImage, cloudLibrary, defaultLibrary, changeLibrary, trashBoard, loadBoard, saveBoard, boardPreview, scanLibrary, trashNote, trashNoteDetails, writeNote } from '../runtime/library.ts'
import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, nativeImage, safeStorage, shell } from 'electron'
import { z } from 'zod'
import { avatarSize } from '../shared/avatar.ts'
import { channels } from '../shared/channels.ts'
import { chatWebUrl, chatGroupEditSchema, chatGroupSchema, chatMessageSchema } from '../shared/chat.ts'
import { defaultPersonalProfile, personalProfileSchema, profileRequest, type PersonalProfile } from '../shared/personal-profile.ts'
import { readIdentity, writeIdentity } from '../runtime/library-profile.ts'
import { agentDriver, agentIdSchema, botSchema, projectSchema, resolveWorkflowSteps, snapshotProject, taskInputSchema, taskMessageLimit, workflowSchema, type Bot, type Project, type Workflow } from '../shared/workflow.ts'
import { withAgentEndpoint } from '../runtime/agent-endpoint.ts'
import { AgentSettingsStore } from '../runtime/agent-settings.ts'
import { ChatEngine } from '../runtime/chat-engine.ts'
import { ClaudeExecutor } from '../runtime/claude.ts'
import { CodexExecutor } from '../runtime/codex.ts'
import { CommandExecutor } from '../runtime/command-agent.ts'
import { readWorkspacePreview } from '../runtime/file-preview.ts'
import { SqliteStore } from '../runtime/store.ts'
import { WorkflowEngine, type StepExecutor } from '../runtime/workflow-engine.ts'

import { createNotch } from './notch.ts'

let notch:ReturnType<typeof createNotch> | undefined
const entry = join(__dirname, '../renderer/index.html')
const entryUrl = pathToFileURL(entry).href
const personalProfileSetting = 'personal-profile'
let window: BrowserWindow | undefined
let quitting = false

function showWindow() {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    return
  }
  const main = new BrowserWindow({
    width: 1320, height: 860, minWidth: 840, minHeight: 620, show: false, backgroundColor: '#171b22',
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: true,
      trafficLightPosition: { x: 15, y: 25 },
    }),
    webPreferences: { preload: join(__dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window = main
  main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  main.webContents.on('will-navigate', (event) => event.preventDefault())
  main.once('ready-to-show', () => main.show())
  if (process.platform === 'darwin') {
    main.on('close', event => {
      if (quitting || main.webContents.isCrashed()) return
      event.preventDefault()
      main.hide()
    })
    // A cancelled Cmd+Q must not turn the next ordinary close into a real quit.
    main.webContents.on('will-prevent-unload', () => {
      if (!quitting) return
      quitting = false
      showWindow()
    })
    // Request a fresh frame after occlusion without keeping hidden timers active.
    main.on('focus', () => main.webContents.invalidate())
  }
  main.on('closed', () => { window = undefined })
  void main.loadFile(entry)
}

function register(channel: string, handler: (...args: unknown[]) => unknown) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    const main = event.sender === window?.webContents && event.senderFrame?.url === entryUrl
    const panel = notch?.owns(event) && (channel === channels.loadLibrary || channel === channels.saveNote ||
      channel === channels.saveNoteImage ||
      (channel === channels.apple && (args[0] as {connect?:unknown})?.connect === false))
    if (!main && !panel) throw new Error('Unknown Meshwork window.')
    return handler(...args)
  })
}

function verifyDirectory(path: string) {
  if (!isAbsolute(path) || !statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Choose an existing workspace folder.')
  }
}

function verifyAvatar(avatar: string | null | undefined, label: string) {
  if (!avatar) return
  const { width, height } = nativeImage.createFromDataURL(avatar).getSize()
  if (width !== avatarSize || height !== avatarSize) throw new Error(`Choose a valid ${label} image.`)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('before-quit', () => { quitting = true })
  app.on('second-instance', () => { if (app.isReady()) showWindow() })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

  void app.whenReady().then(() => {
    if (app.dock) app.dock.setIcon(join(app.getAppPath(), 'assets', 'dock-icon.png'))

    const store = new SqliteStore(join(app.getPath('userData'), 'meshwork.sqlite'))
    register(channels.apple, queryApple)
    register(channels.writeApple, input => queueLibraryChange(()=>writeApple(input)))
    const libraryKey = 'document-library'
    async function libraryRoot() {
      const selected = store.getSetting(libraryKey)
      if (selected) return selected
      const root = await defaultLibrary(join(app.getPath('userData'),'Documents'),process.platform === 'darwin' ? app.getPath('home') : undefined)
      if (!store.getSetting(libraryKey)) store.setSetting(libraryKey,root)
      return store.getSetting(libraryKey) ?? root
    }
    let writes = Promise.resolve()
    register(channels.trashBook, input=>queueLibraryChange(root=>trashBook(root,input,async (title,zh)=>{
      const result=await dialog.showMessageBox(window!,{
        type:'warning',buttons:zh?['取消','移到废纸篓']:['Cancel','Move to Trash'],defaultId:0,cancelId:0,
        message:zh?'删除「'+title+'」？':'Delete “'+title+'”?',
        detail:zh?'书库副本、进度和批注将一同移到废纸篓。删除会同步到使用同一文档库的设备。导入前的原文件和阅读笔记会保留。':
          'The library copy, progress and annotations will move to Trash on this device. Deletion syncs across the shared library. The original file and reading notes will be kept.'
      })
      return result.response===1
    },path=>shell.trashItem(path))))
    register(channels.listBooks, input=>queueLibraryChange(root=>listBooks(root,input)))
    register(channels.readBook, input=>queueLibraryChange(root=>readBook(root,input)))
    register(channels.saveBook, input=>queueLibraryChange(root=>saveBook(root,input)))
    register(channels.updateRss,input=>queueLibraryChange(root=>updateRss(root,input)))
    register(channels.fetchReading,fetchReading)
    register(channels.loadLibrary, async () => scanLibrary(await libraryRoot()))
    register(channels.chooseLibrary, async () => {
      const choice = await dialog.showOpenDialog(window!, {
        title: 'Choose a dedicated Meshwork folder in iCloud Drive or on this computer',
        properties: ['openDirectory', 'createDirectory'],
      })
      if (choice.canceled) return null
      const library = await scanLibrary(await realpath(choice.filePaths[0]))
      store.setSetting(libraryKey, library.root)
      return library
    })
    function queueLibraryChange<T>(operation: (root: string) => Promise<T>) {
      const result = writes.then(async () => operation(await libraryRoot()))
      writes = result.then(() => {}, () => {})
      return result
    }
    register(channels.saveShortcuts, input => queueLibraryChange(root => saveShortcuts(root,input)))
    register(channels.trashSubtarget, input => queueLibraryChange(root => trashSubtarget(root,input,async (title,zh)=>{
      const {response}=await dialog.showMessageBox(window!,{
        type:'warning',message:zh?'将此子目标移到废纸篓？':'Move this subtarget to Trash?',
        detail:title+'\n\n'+(zh?'复盘记录将一并移到废纸篓。删除会同步到共享资料库，关联文档会保留。':
          'Reviews will move to Trash with this subtarget. Deletion syncs across the shared library. Linked documents will be kept.'),
        buttons:zh?['取消','移到废纸篓']:['Cancel','Move to Trash'],defaultId:0,cancelId:0,
      })
      return response===1
    },path=>shell.trashItem(path))))
    register(channels.saveTarget, input => queueLibraryChange(root => saveTarget(root,input)))
    register(channels.changeLibrary, input => queueLibraryChange(root => changeLibrary(root,input)))
    register(channels.useCloudLibrary, async () => {
      if (process.platform !== 'darwin') throw new Error('iCloud Drive is available on macOS.')
      const library = await scanLibrary(await cloudLibrary(app.getPath('home')))
      store.setSetting(libraryKey,library.root)
      return library
    })
    register(channels.loadBoard, input => queueLibraryChange(root => loadBoard(root, input)))
    register(channels.saveNoteImage, input => queueLibraryChange(root => saveNoteImage(root, input)))
    register(channels.readNoteImage, input => queueLibraryChange(root => readNoteImage(root, input)))
    register(channels.trashBoard, input => queueLibraryChange(root => trashBoard(root, input, async (path, language) => {
      const zh = language === 'zh-CN'
      const { response } = await dialog.showMessageBox(window!, {
        type: 'warning', message: zh ? '将此画板移到废纸篓？' : 'Move this drawing to Trash?',
        detail: path, buttons: zh ? ['取消', '移到废纸篓'] : ['Cancel', 'Move to Trash'], defaultId: 0, cancelId: 0,
      })
      return response === 1
    }, path => shell.trashItem(path))))
    register(channels.saveBoard, input => queueLibraryChange(root => saveBoard(root, input)))
    register(channels.boardPreview, input => queueLibraryChange(root => boardPreview(root, input)))
    let syncGeneration=0
    async function syncCalendar(root:string) {
      const generation=syncGeneration
      const config=loadPersonalProfile().taskCalendar
      if (!config || root!==config.root || process.platform!=='darwin') return {changed:false,refresh:false,errors:[]}
      return syncTaskCalendar(store,config,undefined,()=>generation===syncGeneration && store.getSetting(libraryKey)===root)
    }
    register(channels.syncTasks, () => queueLibraryChange(syncCalendar))
    register(channels.saveNote, input => queueLibraryChange(async root => {
      const note=await writeNote(root,input)
      if (loadPersonalProfile().taskCalendar?.root===root) {
        recordTaskRemoval(store,root,note.path,note.body)
        // The notch can complete an item even when the main window is closed.
        if (!window) void queueLibraryChange(syncCalendar).catch(error=>console.warn('Calendar sync deferred',error))
      }
      return note
    }))
    function loadPersonalProfile() {
      const saved = store.getSetting(personalProfileSetting)
      return saved ? personalProfileSchema.parse(JSON.parse(saved)) : defaultPersonalProfile
    }
    register(channels.exportNotePdf, async input => exportNotePdf(window!,await libraryRoot(),input,loadPersonalProfile().debugMode))
    register(channels.trashNote, input => queueLibraryChange(async root => {
      const removed=await trashNote(root, input, async note => {
        const { response } = await dialog.showMessageBox(window!, {
          type: 'warning', message: isStandalone(note.path) ? 'Move this task to Trash?' : 'Move this note to Trash?',
          ...trashNoteDetails(root, note, loadPersonalProfile().debugMode),
          buttons: ['Cancel', 'Move to Trash'], defaultId: 0, cancelId: 0,
        })
        return response === 1
      }, path => shell.trashItem(path))
      if (removed && loadPersonalProfile().taskCalendar?.root===root) {
        recordTaskRemoval(store,root,(input as {path:string}).path)
      }
      return removed
    }))
    const settings = new AgentSettingsStore(store, {
      encrypt(value) {
        if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
          throw new Error('The system credential store is unavailable. Unlock it before saving an API key.')
        }
        return safeStorage.encryptString(value).toString('base64')
      },
      decrypt(value) { return safeStorage.decryptString(Buffer.from(value, 'base64')) },
    })
    const executors = { codex: CodexExecutor, claude: ClaudeExecutor, command: CommandExecutor }
    const changed = () => {
      if (window && !window.isDestroyed()) window.webContents.send(channels.changed)
    }
    const executor: StepExecutor = {
      execute: (execution) => {
        const Executor = executors[agentDriver(execution.agent)]
        const executor = new Executor(() => settings.executable(execution.agent.id))
        return withAgentEndpoint(execution.agent, settings.apiKey(execution.agent), (endpoint) => executor.execute(execution, endpoint))
      },
    }
    const engine = new WorkflowEngine(store, executor, changed)
    const chat = new ChatEngine(store, executor, () => settings.select(settings.defaultAgent), (id) => {
      if (window && !window.isDestroyed()) window.webContents.send(channels.chatChanged, id)
    })
    const uuid = z.uuid()
    register(channels.load, () => ({
      bots: store.listBots(), workflows: store.listWorkflows(), projects: store.listProjects(), tasks: store.listTasks(),
      defaultAgent: settings.defaultAgent, agents: settings.list(),
    }))
    register(channels.listChats, () => store.listChats())
    register(channels.openChatLink, raw => {
      const url=chatWebUrl(raw)
      if (!url) throw new Error('Invalid web address.')
      return shell.openExternal(url)
    })
    register(channels.loadChat, (id) => chat.load(uuid.parse(id)))
    register(channels.createChatGroup, (raw) => chat.createGroup(chatGroupSchema.parse(raw)))
    register(channels.updateChatGroup, (id, raw) => {
      const input = chatGroupEditSchema.parse(raw)
      verifyAvatar(input.avatar, 'group avatar')
      return chat.updateGroup(uuid.parse(id), input)
    })
    register(channels.clearChatGroupHistory, (id) => { chat.clearGroupHistory(uuid.parse(id)) })
    register(channels.sendChatMessage, (id, raw) => chat.send(uuid.parse(id), chatMessageSchema.parse(raw)))
    register(channels.stopChatDiscussion, (id, discussionId) => chat.stopDiscussion(uuid.parse(id), uuid.parse(discussionId)))
    register(channels.loadPersonalProfile, async ():Promise<PersonalProfile> => {
      const local = loadPersonalProfile()
      const root = await libraryRoot()
      try {
        const saved = await readIdentity(root)
        if (saved) verifyAvatar(saved.data.avatar,'profile')
        return {...local,...saved?.data,libraryProfile:{root,revision:saved?.revision ?? null,publish:!!saved}}
      } catch {
        return {...local,libraryProfile:{root,revision:null,publish:false,unavailable:true}}
      }
    })
    register(channels.savePersonalProfile, raw => queueLibraryChange(async root => {
      const parsed = profileRequest.safeParse(raw)
      if (!parsed.success) throw new Error(parsed.error.issues[0].message)
      const {libraryProfile, ...profile} = parsed.data
      if (libraryProfile && libraryProfile.root !== root) throw new Error('Document library changed. Refresh first.')
      verifyAvatar(profile.avatar, 'profile')
      const local = loadPersonalProfile()
      if (libraryProfile?.publish) {
        if (libraryProfile.unavailable) throw new Error('Library profile unavailable.')
        libraryProfile.revision = await writeIdentity(root,profile,libraryProfile.revision)
      }
      const settings = libraryProfile?.publish ? {...profile,nickname:local.nickname,avatar:local.avatar} : profile
      store.setSetting(personalProfileSetting, JSON.stringify(settings))
      syncGeneration++
      notch?.enable(profile.notchEnabled !== false)
      return {...profile,libraryProfile}
    }))
    register(channels.saveBot, (raw, id) => {
      const input = botSchema.parse(raw)
      const existing = id === undefined ? undefined : store.getBot(uuid.parse(id))
      if (id !== undefined && !existing) throw new Error('Bot could not be found.')
      const bot: Bot = {
        ...input, id: existing?.id ?? randomUUID(), version: (existing?.version ?? 0) + 1, updatedAt: new Date().toISOString(),
      }
      store.saveBot(bot)
      changed()
      return bot
    })
    register(channels.saveWorkflow, (raw, id) => {
      const input = workflowSchema.parse(raw)
      const existing = id === undefined ? undefined : store.getWorkflow(uuid.parse(id))
      if (id !== undefined && !existing) throw new Error('Workflow could not be found.')
      const workflow: Workflow = {
        ...input, id: existing?.id ?? randomUUID(), version: (existing?.version ?? 0) + 1, updatedAt: new Date().toISOString(),
      }
      resolveWorkflowSteps(workflow.steps, (botId) => store.getBot(botId))
      store.saveWorkflow(workflow)
      changed()
      return workflow
    })
    register(channels.saveProject, async (raw, id) => {
      const input = projectSchema.parse(raw)
      verifyDirectory(input.workspace)
      const existing = id === undefined ? undefined : store.getProject(uuid.parse(id))
      if (id !== undefined && !existing) throw new Error('Project could not be found.')
      if (input.workflowId && !store.getWorkflow(input.workflowId)) throw new Error('The project workflow could not be found.')
      if (input.workspace !== existing?.workspace) {
        const { response } = await dialog.showMessageBox(window!, {
          type: 'question',
          message: 'Authorize workspace access?',
          detail: `${input.workspace}\n\nCoding agents can read files in this folder and may modify them according to the workflow’s permissions.`,
          buttons: ['Cancel', 'Authorize and save'],
          defaultId: 0,
          cancelId: 0,
        })
        if (response !== 1) return null
        verifyDirectory(input.workspace)
        if (existing && store.getProject(existing.id)?.version !== existing.version) {
          throw new Error('The project changed while authorization was pending. Reopen the project and try again.')
        }
      }
      const project: Project = {
        ...input, id: existing?.id ?? randomUUID(), version: (existing?.version ?? 0) + 1, updatedAt: new Date().toISOString(),
      }
      store.saveProject(project)
      changed()
      return project
    })
    register(channels.deleteProject, (id, version) => {
      if (!store.deleteProject(uuid.parse(id), z.int().positive().parse(version))) {
        throw new Error('The project changed or was removed. Reopen the project list and try again.')
      }
      changed()
    })
    register(channels.startTask, (raw) => {
      const input = taskInputSchema.parse(raw)
      const project = store.getProject(input.projectId)
      if (!project) throw new Error('Choose an existing project.')
      verifyDirectory(project.workspace)
      const workflow = project.workflowId ? store.getWorkflow(project.workflowId) : undefined
      const agent = settings.select(input.agent ?? settings.defaultAgent)
      const snapshot = snapshotProject(project, workflow, (id) => store.getBot(id), agent)
      if (snapshot.steps.some((step) => step.kind === 'codex')) settings.executable(agent.id)
      const item = input.item
      if (item && store.listTasks().some(t => t.trigger.kind === 'manual' && t.trigger.item?.id === item.id
        && t.trigger.item.root === item.root && !['failed','interrupted','cancelled','completed'].includes(t.status))) {
        throw new Error('This item already has an active task. Open it from Tasks.')
      }
      return engine.enqueue(snapshot, { kind: 'manual', objective: input.objective, ...(item && { item }) }, agent)
    })
    register(channels.cancelTask, (id) => engine.cancel(uuid.parse(id)))
    register(channels.deleteTask, (id) => engine.deleteTask(uuid.parse(id)))
    register(channels.previewTaskFile, (id, rawPath) => {
      const task = store.getTask(uuid.parse(id))
      const path = z.string().min(1).max(4096).parse(rawPath)
      if (!task) throw new Error('Task could not be found.')
      if (!task.attempts.some((attempt) => attempt.result?.files.includes(path))) throw new Error('The file is not in this task’s results.')
      return readWorkspacePreview(task.project.workspace, path)
    })
    register(channels.retryTask, (id) => engine.retry(uuid.parse(id)))
    register(channels.sendFollowUp, (id, text) => {
      engine.sendFollowUp(uuid.parse(id), z.string().trim().min(1).max(taskMessageLimit).parse(text))
    })
    register(channels.completeTask, (id) => engine.completeTask(uuid.parse(id)))
    register(channels.completeHumanStep, (id, accepted, note, stepIndex) => {
      engine.completeHumanStep(uuid.parse(id), z.boolean().parse(accepted), z.string().trim().min(1).max(12_000).parse(note), z.number().int().min(0).optional().parse(stepIndex))
    })
    register(channels.answerApproval, (taskId, approvalId, accepted) => {
      engine.answerApproval(uuid.parse(taskId), uuid.parse(approvalId), z.boolean().parse(accepted))
    })
    register(channels.chooseWorkspace, async () => {
      const result = await dialog.showOpenDialog(window!, { title: 'Choose a workspace', properties: ['openDirectory'] })
      return result.canceled ? null : result.filePaths[0] ?? null
    })
    register(channels.chooseAgentExecutable, async (rawAgent) => {
      const agent = rawAgent === undefined ? undefined : agentIdSchema.parse(rawAgent)
      const name = agent ? settings.get(agent).name : 'agent'
      const result = await dialog.showOpenDialog(window!, { title: `Choose the ${name} executable`, properties: ['openFile'] })
      const selected = result.canceled ? null : result.filePaths[0] ?? null
      if (selected && agent) {
        settings.setExecutable(agent, selected)
        changed()
      }
      return selected
    })
    register(channels.saveAgentProfile, (raw, id) => {
      const agent = settings.saveProfile(raw, id === undefined ? undefined : agentIdSchema.parse(id))
      changed()
      return agent
    })
    register(channels.resetAgentExecutable, (agent) => { settings.setExecutable(agentIdSchema.parse(agent), ''); changed() })
    register(channels.saveAgentConnection, (agent, raw) => {
      settings.setConnection(agentIdSchema.parse(agent), raw)
      changed()
    })
    register(channels.setDefaultAgent, (agent) => { settings.setDefault(agentIdSchema.parse(agent)); changed() })

    let closing = false
    // Allow renderer beforeunload to cancel closing before shutting down storage.
    app.on('will-quit', (event) => {
      if (closing) return
      event.preventDefault()
      closing = true
      void Promise.all([engine.stop(), chat.stop(), writes]).finally(() => { store.close(); app.exit(0) })
    })
    if (process.platform === 'darwin') {
      notch=createNotch(entry,join(__dirname,'../preload/index.cjs'),showWindow)
      notch.enable(loadPersonalProfile().notchEnabled !== false)
    }
    engine.start()
    chat.start()
    app.on('activate', showWindow)
    showWindow()
  }).catch((error: unknown) => {
    console.error('Meshwork could not open.', error)
    dialog.showErrorBox('Meshwork could not open', error instanceof Error ? error.message : String(error))
    app.quit()
  })
}
