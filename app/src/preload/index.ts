import { contextBridge, ipcRenderer } from 'electron'

const on = (ch: string, cb: (...a: any[]) => void) => {
  const h = (_: unknown, ...a: any[]) => cb(...a)
  ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h)
}

contextBridge.exposeInMainWorld('ts', {
  call: (name: string, ...args: unknown[]) => ipcRenderer.invoke('api', name, ...args),
  savePdf: (name: string) => ipcRenderer.invoke('export:pdf', name),
  saveText: (name: string, content: string) => ipcRenderer.invoke('export:save', name, content),
  importCsv: () => ipcRenderer.invoke('import:csv'),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  backupStatus: () => ipcRenderer.invoke('backup:status'),
  restoreBackup: () => ipcRenderer.invoke('backup:restore'),
  closeQuick: () => ipcRenderer.invoke('quick:close'),
  closeSwitch: () => ipcRenderer.invoke('switch:close'),
  openSwitch: () => ipcRenderer.invoke('switch:open'),
  setAutostart: (on: boolean) => ipcRenderer.invoke('autostart:set', on),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  lockState: () => ipcRenderer.invoke('lock:state'),
  unlock: (pin: string) => ipcRenderer.invoke('lock:unlock', pin),
  lockNow: () => ipcRenderer.invoke('lock:now'),
  setPin: (n: string, cur?: string) => ipcRenderer.invoke('lock:set', n, cur),
  removePin: (cur: string) => ipcRenderer.invoke('lock:remove', cur),
  setLockAfter: (min: number) => ipcRenderer.invoke('lock:setAfter', min),
  voice: {
    status: () => ipcRenderer.invoke('voice:status'),
    install: (name: string) => ipcRenderer.invoke('voice:install', name),
    remove: (name: string) => ipcRenderer.invoke('voice:remove', name),
    transcribe: (samples: Float32Array) => ipcRenderer.invoke('voice:transcribe', samples),
    onProgress: (cb: (p: { name: string; pct: number; file: string }) => void) => on('voice-progress', cb)
  },
  sync: {
    status: () => ipcRenderer.invoke('sync:status'),
    connect: (url: string, email: string, password: string) => ipcRenderer.invoke('sync:connect', url, email, password),
    disconnect: () => ipcRenderer.invoke('sync:disconnect'),
    now: () => ipcRenderer.invoke('sync:now'),
    onStatus: (cb: (s: unknown) => void) => on('sync-status', cb)
  },
  testReminder: () => ipcRenderer.invoke('test:reminder'),
  applyHotkeys: () => ipcRenderer.invoke('hotkeys:apply'),
  onReminder: (cb: (due: { id: number; kind: string; label: string | null }[]) => void) => on('reminder-fired', cb),
  onIdle: (cb: () => void) => on('idle-away', cb),
  testIdle: (v: number | null) => ipcRenderer.invoke('test:idle', v),
  onLockChanged: (cb: (l: boolean) => void) => on('lock-changed', cb),
  onChanged: (cb: () => void) => on('changed', cb),
  onNavigate: (cb: (p: string) => void) => on('navigate', cb),
  onFocus: (cb: () => void) => on('focus', cb)
})
