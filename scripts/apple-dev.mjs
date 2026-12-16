import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'

if (process.platform !== 'darwin') throw Error('Apple integration requires macOS.')
const electron = createRequire(import.meta.url)('electron')
const headers = resolve(dirname(process.execPath),'../include/node')
if (!existsSync(join(headers,'node_api.h'))) throw Error('Install Node with Node-API headers.')
const run = (command,...args) => execFileSync(command,args,{stdio:'inherit'})
mkdirSync('dist/native',{recursive:true})
run('xcrun','clang++','-std=c++17','-bundle','-fobjc-arc','-mmacosx-version-min=14.0',
  '-I'+headers,'-undefined','dynamic_lookup','-framework','Foundation','-framework','AppKit','-framework','EventKit',
  'native/eventkit.mm','-o','dist/native/eventkit.node')

// Use a separate development bundle so the installed Electron distribution stays untouched.
const bundle = 'dist/native/Meshwork.app'
run('/usr/bin/ditto',resolve(dirname(electron),'../..'),bundle)
const iconset = 'dist/native/Meshwork.iconset'
mkdirSync(iconset,{recursive:true})
for (const size of [16,32,128,256,512]) {
  for (const scale of [1,2]) {
    const file = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
    run('/usr/bin/sips','-Z',String(size * scale),'assets/dock-icon.png','--out',join(iconset,file))
  }
}
run('/usr/bin/iconutil','-c','icns',iconset,'-o',join(bundle,'Contents/Resources/Meshwork.icns'))
const plist = join(bundle,'Contents/Info.plist')
for (const [key,value] of Object.entries({
  CFBundleIdentifier:'app.meshwork.desktop.dev',
  CFBundleIconFile:'Meshwork.icns',
  CFBundleDisplayName:'Meshwork', CFBundleName:'Meshwork',
  NSCalendarsFullAccessUsageDescription:'View, create, edit and delete events in your selected calendars.',
  NSRemindersFullAccessUsageDescription:'View, create, edit, complete and delete reminders in your selected lists.',
})) run('/usr/bin/plutil','-replace',key,'-string',value,plist)
run('/usr/bin/codesign','--force','--sign','-',bundle)
// ditto preserves Electron's 1980 bundle timestamp. Refresh it after signing
// so macOS invalidates the cached Finder and minimized-window icons.
run('/usr/bin/touch',bundle)
