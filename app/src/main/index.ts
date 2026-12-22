import { app, BrowserWindow, Notification, ipcMain, Menu, Tray, nativeImage, globalShortcut, powerMonitor, dialog, shell, session } from 'electron'
import { join } from 'node:path'
import { writeFileSync, readFileSync, copyFileSync, mkdirSync, readdirSync, unlinkSync, existsSync } from 'node:fs'
import { openDb, dbPath, getDb } from './db'
import * as api from './api'
import { tick } from './scheduler'
import * as lock from './lock'
import * as voice from './voice'
import { initIdle } from './idle'
import { fmtDur } from '../core/time'
import icon from '../../resources/icon.png?asset'

let win: BrowserWindow | null = null
let quick: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let hiddenAt: number | null = null

/** Wrap an IPC handler so it refuses to run while the app is locked. */
const guard = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => { if (lock.isLocked()) throw new Error('LOCKED'); return fn(...a) }
const broadcast = (ch: string, ...a: unknown[]) => BrowserWindow.getAllWindows().forEach(w => w.webContents.send(ch, ...a))

if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => showMain())

function load(w: BrowserWindow, hash = '') {
  if (process.env['ELECTRON_RENDERER_URL']) w.loadURL(process.env['ELECTRON_RENDERER_URL'] + hash)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { hash: hash.replace('#', '') })
}
function makeWindow(opts: Electron.BrowserWindowConstructorOptions, hash = ''): BrowserWindow {
  const w = new BrowserWindow({
    show: false, backgroundColor: '#0f1115', autoHideMenuBar: true, icon,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    ...opts
  })
  // Never navigate away or open arbitrary windows from the renderer.
  w.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', e => e.preventDefault())
  load(w, hash)
  return w
}
function showMain(page?: string) {
  if (hiddenAt !== null && Date.now() - hiddenAt >= lock.autoLockMinutes() * 60_000) lock.lockNow()
  hiddenAt = null
  if (!win || win.isDestroyed()) {
    win = makeWindow({ width: 1100, height: 760, title: 'Timesheets' })
    win.on('close', e => { if (!quitting) { e.preventDefault(); hiddenAt = Date.now(); win!.hide() } }) // keep running in tray for reminders
    win.once('ready-to-show', () => win!.show())
  } else { win.show(); win.focus() }
  if (page) win.webContents.send('navigate', page)
}
function showQuick() {
  if (quick && !quick.isDestroyed()) { quick.show(); quick.focus(); quick.webContents.send('focus'); return }
  quick = makeWindow({ width: 520, height: 470, resizable: false, alwaysOnTop: true, title: 'Quick add', minimizable: false }, '#quick')
  quick.once('ready-to-show', () => quick!.show())
  quick.on('blur', () => { /* stay open until Esc/save so it doesn't vanish mid-typing */ })
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }))
  tray.setToolTip('Timesheets')
  const refresh = () => {
    const t = lock.isLocked() ? { day: null, onBreak: false, running: null } as any : api.today()
    tray!.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Timesheets', click: () => showMain() },
      { label: 'Quick add…  (Ctrl+Alt+L)', click: showQuick },
      { type: 'separator' },
      { label: t.day?.checkin_at ? 'Check in (done)' : 'Check in', enabled: !t.day?.checkin_at, click: () => { if (lock.isLocked()) return showMain(); api.checkIn(); refresh(); win?.webContents.send('changed') } },
      { label: 'Check out', enabled: !!t.day?.checkin_at && !t.day?.checkout_at, click: () => { if (lock.isLocked()) return showMain(); api.checkOut(); refresh(); win?.webContents.send('changed') } },
      { label: t.onBreak ? 'End break' : 'Start break', enabled: !!t.day?.checkin_at && !t.day?.checkout_at, click: () => { if (lock.isLocked()) return showMain(); t.onBreak ? api.endBreak() : api.startBreak(); refresh(); win?.webContents.send('changed') } },
      { label: t.running ? `Stop timer${lock.isLocked() ? '' : ` (${t.running.title})`}` : 'No timer running', enabled: !!t.running, click: () => { if (lock.isLocked()) return showMain(); api.stopTimer(); refresh(); win?.webContents.send('changed') } },
      { label: 'Lock now', enabled: lock.hasPin() && !lock.isLocked(), click: () => lock.lockNow() },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit() } }
    ]))
  }
  refresh(); tray.on('click', () => showMain())
  setInterval(refresh, 60_000)
  ipcMain.on('tray:refresh', refresh)
}

function backup(): string {
  const dir = api.getSettings().backup_dir || join(app.getPath('documents'), 'TimesheetsBackups')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 10)
  const out = join(dir, `timesheets-${stamp}.db`)
  if (existsSync(out)) unlinkSync(out)
  getDb().exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`) // consistent snapshot, safe while app is open
  const old = readdirSync(dir).filter(f => /^timesheets-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -14)
  old.forEach(f => unlinkSync(join(dir, f)))
  return out
}

function registerIpc() {
  // Whitelist: only exported functions of api.ts are callable by name.
  ipcMain.handle('api', (_e, name: string, ...args: unknown[]) => {
    if (lock.isLocked()) throw new Error('LOCKED')
    const fn = (api as Record<string, unknown>)[name]
    if (typeof fn !== 'function') throw new Error(`Unknown api: ${name}`)
    const r = fn(...args)
    if (!/^(get|getIdlePending|list|lists|today|day|dayLog|insights|report|entries|entrySessions|weekGrid|missing)/.test(name)) {   // any write -> refresh all windows
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('changed')); ipcMain.emit('tray:refresh')
    }
    return r
  })
  ipcMain.handle('export:save', guard(async (_e, defaultName: string, content: string) => {
    const r = await dialog.showSaveDialog({ defaultPath: defaultName }); if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, content, 'utf8'); return r.filePath
  }))
  ipcMain.handle('import:csv', guard(async () => {
    const r = await dialog.showOpenDialog({ filters: [{ name: 'CSV', extensions: ['csv'] }], properties: ['openFile'] })
    if (r.canceled) return 0
    return api.importLegacyCsv(readFileSync(r.filePaths[0], 'utf8'))
  }))
  ipcMain.handle('lock:state', () => lock.state())
  ipcMain.handle('lock:unlock', (_e, pin: string) => lock.unlock(String(pin ?? '')))
  ipcMain.handle('lock:now', () => lock.lockNow())
  ipcMain.handle('lock:set', (_e, n: string, cur?: string) => { if (lock.isLocked()) return { ok: false, error: 'Locked' }; return lock.setPin(String(n ?? ''), cur) })
  ipcMain.handle('lock:remove', (_e, cur: string) => { if (lock.isLocked()) return { ok: false, error: 'Locked' }; return lock.removePin(String(cur ?? '')) })
  ipcMain.handle('lock:setAfter', (_e, min: number) => { if (lock.isLocked()) return false; api.setSetting('lock_after_min', String(Math.max(0, Math.round(+min || 0)))); return true })
  ipcMain.handle('backup:now', guard(() => backup()))
  ipcMain.handle('notify:test', guard(() => new Promise(res => {
    // Resolves with whether Windows accepted the toast. Fails when the app has no Start-menu shortcut/AppUserModelID (e.g. unpacked dev copy).
    let done = false; const fin = (r: { ok: boolean; error?: string }) => { if (!done) { done = true; res(r) } }
    if (!Notification.isSupported()) return fin({ ok: false, error: 'Notifications are not supported here' })
    const n = new Notification({ title: 'Timesheets', body: 'Test reminder. If you can see this, reminders work.' })
    n.on('show', () => fin({ ok: true })); n.on('failed', (_e, err) => fin({ ok: false, error: String(err) }))
    n.show(); setTimeout(() => fin({ ok: false, error: 'Windows did not confirm it. Check Focus Assist / notification settings, and use the installed app.' }), 4000)
  })))
  ipcMain.handle('quick:close', () => { quick?.hide() })
  ipcMain.handle('autostart:set', (_e, on: boolean) => { app.setLoginItemSettings({ openAtLogin: on }); return app.getLoginItemSettings().openAtLogin })
  // ---- voice dictation: local Whisper. Audio arrives as 16 kHz samples, is transcribed in a worker and discarded; only text returns.
  ipcMain.handle('voice:status', guard(() => voice.status(api.getSettings().voice_model)))
  ipcMain.handle('voice:install', guard(async (e, name: string) => {
    if (!voice.isModel(name)) throw new Error('Unknown model')
    await voice.install(name, (pct, file) => e.sender.send('voice-progress', { name, pct, file }))
    api.setSetting('voice_model', name); return voice.status(name)
  }))
  ipcMain.handle('voice:remove', guard((_e, name: string) => { if (!voice.isModel(name)) throw new Error('Unknown model'); voice.remove(name); return voice.status(api.getSettings().voice_model) }))
  ipcMain.handle('voice:transcribe', guard((_e, samples: unknown) => {
    const s = api.getSettings(); const m = voice.isModel(s.voice_model) ? s.voice_model : 'base.en'
    return voice.transcribe(samples, m, s.voice_vocab ?? '')
  }))
  ipcMain.handle('autostart:get', () => app.getLoginItemSettings().openAtLogin)
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.personal.timesheets')
  // Microphone: allowed for this app's own pages only, audio only (never camera/screen); every other permission is denied.
  const own = (u: string) => u.startsWith('file://') || (!!process.env['ELECTRON_RENDERER_URL'] && u.startsWith(process.env['ELECTRON_RENDERER_URL']))
  const audioOnly = (d: any) => !d?.mediaTypes || (d.mediaTypes.length > 0 && d.mediaTypes.every((t: string) => t === 'audio'))
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(perm === 'media' && own(wc.getURL()) && audioOnly(d)))
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin, d) => perm === 'media' && own(origin || wc?.getURL() || '') && audioOnly(d))
  openDb(dbPath())
  lock.initLock(); lock.onLockChange(l => { broadcast('lock-changed', l); ipcMain.emit('tray:refresh') })
  registerIpc()
  buildTray()
  showMain()
  globalShortcut.register('Control+Alt+L', showQuick)
  const run = () => { try { tick(rule => showMain(rule.kind === 'checkin' || rule.kind === 'checkout' ? 'today' : rule.kind === 'weekly_review' ? 'reviews' : 'today')) } catch (e) { console.error('tick', e) } }
  try { api.purgeTrash(30) } catch (e) { console.error('purge', e) }   // trash keeps deleted entries 30 days
  setInterval(run, 30_000); setTimeout(run, 3_000)
  // away detection: when the user returns after a long idle/lock/sleep, bring the app forward and ask what to do with that time
  initIdle(seconds => {
    broadcast('idle-away'); showMain()
    if (Notification.isSupported()) { const n = new Notification({ title: 'Welcome back', body: `You were away for ${fmtDur(seconds)}. Choose what to do with that time.` }); n.on('click', () => showMain()); n.show() }
  })
  powerMonitor.on('resume', run); powerMonitor.on('unlock-screen', run); powerMonitor.on('lock-screen', () => lock.lockNow())
  // daily automatic backup, shortly after start
  setTimeout(() => { try { backup() } catch (e) { console.error('backup', e) } }, 20_000)
})
app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => { /* stay alive in tray */ })
