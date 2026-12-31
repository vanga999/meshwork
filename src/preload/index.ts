import { contextBridge, ipcRenderer } from 'electron'
import { channels } from '../shared/channels.ts'
import type { DesktopApi } from '../shared/workflow.ts'

const api: DesktopApi = {
  trashBook: input => ipcRenderer.invoke(channels.trashBook,input),
  listBooks: input => ipcRenderer.invoke(channels.listBooks,input),
  readBook: input => ipcRenderer.invoke(channels.readBook,input),
  saveBook: input => ipcRenderer.invoke(channels.saveBook,input),
  updateRss: input => ipcRenderer.invoke(channels.updateRss,input),
  fetchReading: url => ipcRenderer.invoke(channels.fetchReading,url),
  syncTasks: () => ipcRenderer.invoke(channels.syncTasks),
  notch: action => ipcRenderer.invoke(channels.notch,action),
  onNotchVisible(listener) {
    const callback = (_:unknown,visible:boolean) => listener(visible)
    ipcRenderer.on(channels.notchVisible,callback)
    return () => ipcRenderer.removeListener(channels.notchVisible,callback)
  },
  platform: process.platform,
  writeApple: input => ipcRenderer.invoke(channels.writeApple,input),
  connectApple: kind => ipcRenderer.invoke(channels.apple,{kind,connect:true}),
  readApple: (kind,calendar,day,days) => ipcRenderer.invoke(channels.apple,{kind,connect:false,calendar,day,days}),
  loadBoard: input => ipcRenderer.invoke(channels.loadBoard,input),
  saveNoteImage: input => ipcRenderer.invoke(channels.saveNoteImage,input),
  readNoteImage: input => ipcRenderer.invoke(channels.readNoteImage,input),
  trashBoard: input => ipcRenderer.invoke(channels.trashBoard,input),
  saveBoard: input => ipcRenderer.invoke(channels.saveBoard,input),
  boardPreview: input => ipcRenderer.invoke(channels.boardPreview,input),
  trashSubtarget: input => ipcRenderer.invoke(channels.trashSubtarget,input),
  saveTarget: input => ipcRenderer.invoke(channels.saveTarget,input),
  saveShortcuts: input => ipcRenderer.invoke(channels.saveShortcuts,input),
  loadLibrary: () => ipcRenderer.invoke(channels.loadLibrary),
  useCloudLibrary: () => ipcRenderer.invoke(channels.useCloudLibrary),
  changeLibrary: input => ipcRenderer.invoke(channels.changeLibrary,input),
  chooseLibrary: () => ipcRenderer.invoke(channels.chooseLibrary),
  exportNotePdf: input => ipcRenderer.invoke(channels.exportNotePdf, input),
  trashNote: input => ipcRenderer.invoke(channels.trashNote, input),
  saveNote: (input) => ipcRenderer.invoke(channels.saveNote, input),
  load: () => ipcRenderer.invoke(channels.load),
  loadPersonalProfile: () => ipcRenderer.invoke(channels.loadPersonalProfile),
  savePersonalProfile: (input) => ipcRenderer.invoke(channels.savePersonalProfile, input),
  listChats: () => ipcRenderer.invoke(channels.listChats),
  openChatLink: url => ipcRenderer.invoke(channels.openChatLink,url),
  loadChat: (id) => ipcRenderer.invoke(channels.loadChat, id),
  createChatGroup: (input) => ipcRenderer.invoke(channels.createChatGroup, input),
  updateChatGroup: (id, input) => ipcRenderer.invoke(channels.updateChatGroup, id, input),
  clearChatGroupHistory: (id) => ipcRenderer.invoke(channels.clearChatGroupHistory, id),
  sendChatMessage: (id, input) => ipcRenderer.invoke(channels.sendChatMessage, id, input),
  stopChatDiscussion: (id, discussionId) => ipcRenderer.invoke(channels.stopChatDiscussion, id, discussionId),
  subscribeToChat(listener) {
    const callback = (_event: Electron.IpcRendererEvent, id: string) => listener(id)
    ipcRenderer.on(channels.chatChanged, callback)
    return () => ipcRenderer.removeListener(channels.chatChanged, callback)
  },
  saveBot: (input, id) => ipcRenderer.invoke(channels.saveBot, input, id),
  saveWorkflow: (input, id) => ipcRenderer.invoke(channels.saveWorkflow, input, id),
  saveProject: (input, id) => ipcRenderer.invoke(channels.saveProject, input, id),
  deleteProject: (id, version) => ipcRenderer.invoke(channels.deleteProject, id, version),
  startTask: (input) => ipcRenderer.invoke(channels.startTask, input),
  sendFollowUp: (id, text) => ipcRenderer.invoke(channels.sendFollowUp, id, text),
  completeTask: (id) => ipcRenderer.invoke(channels.completeTask, id),
  cancelTask: (id) => ipcRenderer.invoke(channels.cancelTask, id),
  deleteTask: (id) => ipcRenderer.invoke(channels.deleteTask, id),
  previewTaskFile: (taskId, path) => ipcRenderer.invoke(channels.previewTaskFile, taskId, path),
  retryTask: (id) => ipcRenderer.invoke(channels.retryTask, id),
  completeHumanStep: (id, accepted, note, stepIndex) => ipcRenderer.invoke(channels.completeHumanStep, id, accepted, note, stepIndex),
  answerApproval: (taskId, approvalId, accepted) => ipcRenderer.invoke(channels.answerApproval, taskId, approvalId, accepted),
  chooseWorkspace: () => ipcRenderer.invoke(channels.chooseWorkspace),
  chooseAgentExecutable: (agent) => ipcRenderer.invoke(channels.chooseAgentExecutable, agent),
  saveAgentProfile: (input, id) => ipcRenderer.invoke(channels.saveAgentProfile, input, id),
  resetAgentExecutable: (agent) => ipcRenderer.invoke(channels.resetAgentExecutable, agent),
  saveAgentConnection: (agent, input) => ipcRenderer.invoke(channels.saveAgentConnection, agent, input),
  setDefaultAgent: (agent) => ipcRenderer.invoke(channels.setDefaultAgent, agent),
  subscribe(listener) {
    const callback = () => listener()
    ipcRenderer.on(channels.changed, callback)
    return () => ipcRenderer.removeListener(channels.changed, callback)
  },
}

contextBridge.exposeInMainWorld('meshwork', api)
