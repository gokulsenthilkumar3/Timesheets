import { contextBridge, ipcRenderer } from 'electron'

const on = (ch: string, cb: (...a: any[]) => void) => {
  const h = (_: unknown, ...a: any[]) => cb(...a)
  ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h)
}

contextBridge.exposeInMainWorld('ts', {
  call: (name: string, ...args: unknown[]) => ipcRenderer.invoke('api', name, ...args),
  saveText: (name: string, content: string) => ipcRenderer.invoke('export:save', name, content),
  importCsv: () => ipcRenderer.invoke('import:csv'),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  closeQuick: () => ipcRenderer.invoke('quick:close'),
  setAutostart: (on: boolean) => ipcRenderer.invoke('autostart:set', on),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  onChanged: (cb: () => void) => on('changed', cb),
  onNavigate: (cb: (p: string) => void) => on('navigate', cb),
  onFocus: (cb: () => void) => on('focus', cb)
})
