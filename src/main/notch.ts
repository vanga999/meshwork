import { BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron'
import { pathToFileURL } from 'node:url'
import { hoverState, notchBounds, panelSize } from '../shared/notch.ts'
import { channels } from '../shared/channels.ts'

export function createNotch(entry:string, preload:string, showWindow:()=>void) {
  let panel:BrowserWindow | undefined
  let timer:NodeJS.Timeout | undefined
  let editing=false, ready=false, blocked=false
  let since=0
  const url=pathToFileURL(entry).href+'#notch'
  function owns(event:IpcMainInvokeEvent) {
    return event.sender === panel?.webContents && event.senderFrame?.url === url
  }

  function hide() {
    if (panel?.isVisible()) {
      panel.hide()
      panel.webContents.send(channels.notchVisible,false)
    }
    since=0
    editing=false
  }

  ipcMain.handle(channels.notch, (event,action) => {
    if (!owns(event)) throw new Error('Unknown Meshwork panel.')
    if (action==='ready') ready=true
    if (action==='close' || action==='openMain') {
      blocked=true
      hide()
      if (action==='openMain') showWindow()
    }
    if (action==='edit' || action==='browse') {
      editing=action==='edit'
      since=0
      if (editing && panel?.isVisible()) panel.focus()
    }
  })

  function prepare() {
    panel=new BrowserWindow({
      ...panelSize, type:'panel', show:false, frame:false, transparent:true,
      resizable:false, movable:false, fullscreenable:false, minimizable:false,
      acceptFirstMouse:true, skipTaskbar:true, hasShadow:false, roundedCorners:false, enableLargerThanScreen:true,
      webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false},
    })
    panel.setAlwaysOnTop(true,'pop-up-menu')
    panel.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true})
    panel.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    panel.webContents.on('will-navigate',event=>event.preventDefault())
    panel.on('closed',()=>{ panel=undefined; ready=false; editing=false })
    panel.webContents.on('render-process-gone',()=>panel?.destroy())
    void panel.loadURL(url)
  }

  function poll() {
    const point=screen.getCursorScreenPoint()
    const open=!!panel?.isVisible()
    if (open && editing) return
    const display=screen.getDisplayNearestPoint(point)
    const bounds=notchBounds(display.bounds)
    const area=open ? panel!.getBounds() : bounds
    const inside=(open || display.internal) && Math.abs(point.x-area.x-area.width/2)<(open ? area.width/2 : 96)
      && point.y>=area.y && point.y<area.y+(open ? area.height : 30)
    if (!inside) blocked=false
    if (inside===open || blocked) { since=0; return }
    const now=performance.now()
    since ||= now
    if (!panel && inside) prepare()
    if (hoverState(open,inside,now-since)===open) return
    if (open) return hide()
    if (!ready || !panel) return
    since=0
    panel.setBounds(bounds)
    panel.webContents.send(channels.notchVisible,true)
    panel.showInactive()
  }

  screen.on('display-removed',hide)
  screen.on('display-metrics-changed',hide)
  return {
    owns,
    enable(enabled:boolean) {
      if (timer) clearInterval(timer)
      if (enabled) timer=setInterval(poll,55)
      else { hide(); panel?.destroy() }
    },
  }
}
