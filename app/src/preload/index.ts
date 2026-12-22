import { contextBridge, ipcRenderer } from 'electron'

const on = (ch: string, cb: (...a: any[]) => void) => {
  const h = (_: unknown, ...a: any[]) => cb(...a)
  ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h)
}

contextBridge.exposeInMainWorld('ts', {
  call: (name: string, ...args: unknown[]) => ipcRenderer.invoke('api', name, ...args),
  saveText: (name: string, content: string) => ipcRenderer.invoke('export:save', name, content),
  importCsv: () => ipcRenderer.invoke('import:csv'),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  closeQuick: () => ipcRenderer.invoke('quick:close'),
  setAutostart: (on: boolean) => ipcRenderer.invoke('autostart:set', on),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  lockState: () => ipcRenderer.invoke('lock:state'),
  unlock: (pin: string) => ipcRenderer.invoke('lock:unlock', pin),
  lockNow: () => ipcRenderer.invoke('lock:now'),
  setPin: (n: string, cur?: string) => ipcRenderer.invoke('lock:set', n, cur),
  removePin: (cur: string) => ipcRenderer.invoke('lock:remove', cur),
  setLockAfter: (min: number) => ipcRenderer.invoke('lock:setAfter', min),
  onLockChanged: (cb: (l: boolean) => void) => on('lock-changed', cb),
  onChanged: (cb: () => void) => on('changed', cb),
  onNavigate: (cb: (p: string) => void) => on('navigate', cb),
  onFocus: (cb: () => void) => on('focus', cb)
})
