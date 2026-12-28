import { isReadCall } from './channels'
import { app, BrowserWindow, Notification, ipcMain, Menu, Tray, nativeImage, globalShortcut, powerMonitor, dialog, shell, session, safeStorage } from 'electron'
import { join } from 'node:path'
import { existsSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { openDb } from './db'
import { dbPath } from './paths'
import { backupTo, checkBackup, lastBackup, restoreFrom } from './backup'
import * as api from './api'
import { tick } from './scheduler'
import * as lock from './lock'
import { Link, SyncClient } from './syncClient'
import * as voice from './voice'
import { initIdle } from './idle'
import { fmtDur } from '../core/time'
import icon from '../../resources/icon.png?asset'

let win: BrowserWindow | null = null
let quick: BrowserWindow | null = null
let switcher: BrowserWindow | null = null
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
  quick = makeWindow({ width: 580, height: 560, resizable: false, alwaysOnTop: true, title: 'Quick add', minimizable: false }, '#quick')
  quick.once('ready-to-show', () => quick!.show())
  quick.on('blur', () => { /* stay open until Esc/save so it doesn't vanish mid-typing */ })
}

function showSwitch() {
  if (switcher && !switcher.isDestroyed()) { switcher.show(); switcher.focus(); switcher.webContents.send('focus'); return }
  switcher = makeWindow({ width: 520, height: 520, resizable: false, alwaysOnTop: true, title: 'Switch task', minimizable: false }, '#switch')
  switcher.once('ready-to-show', () => switcher!.show())
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }))
  tray.setToolTip('Timesheets')
  const refresh = () => {
    const t = lock.isLocked() ? { day: null, onBreak: false, running: null } as any : api.today()
    tray!.setToolTip(t.running ? `Timesheets · timer running${lock.isLocked() ? '' : ': ' + t.running.title}` : 'Timesheets')
    if (win && !win.isDestroyed()) win.setOverlayIcon(t.running ? RUNNING_DOT : null, t.running ? 'Timer running' : '')
    tray!.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Timesheets', click: () => showMain() },
      { label: 'Quick add…', click: showQuick },
      { type: 'separator' },
      { label: t.day?.checkin_at ? 'Check in (done)' : 'Check in', enabled: !t.day?.checkin_at, click: () => { if (lock.isLocked()) return showMain(); api.checkIn(); refresh(); win?.webContents.send('changed') } },
      { label: 'Check out', enabled: !!t.day?.checkin_at && !t.day?.checkout_at, click: () => { if (lock.isLocked()) return showMain(); api.checkOut(); refresh(); win?.webContents.send('changed') } },
      { label: t.onBreak ? 'End break' : 'Start break', enabled: !!t.day?.checkin_at && !t.day?.checkout_at, click: () => { if (lock.isLocked()) return showMain(); t.onBreak ? api.endBreak() : api.startBreak(); refresh(); win?.webContents.send('changed') } },
      { label: 'Start / stop timer  (Ctrl+Alt+T)', click: () => { toggleTimerKey(); refresh() } },
      { label: 'Switch to', enabled: !lock.isLocked(), submenu: [
        ...(lock.isLocked() ? [] : api.quickTasks()).filter(q => !q.running).map(q => ({ label: `${q.pinned ? '★ ' : ''}${q.title}${q.project ? `  (${q.project})` : ''}`.replace(/&/g, '&&'),
          click: () => { if (lock.isLocked()) return showMain(); api.continueEntry(q.id); refresh(); broadcast('changed') } })),
        { type: 'separator' as const }, { label: 'All tasks…', click: showSwitch }] },
      ...(t.background ?? []).map((b: any) => ({ label: `Stop background: ${b.title}`.replace(/&/g, '&&'), click: () => { if (lock.isLocked()) return showMain(); api.stopEntry(b.id); refresh(); broadcast('changed') } })),
      { label: t.running ? `Stop timer${lock.isLocked() ? '' : ` (${t.running.title})`}` : 'No timer running', enabled: !!t.running, click: () => { if (lock.isLocked()) return showMain(); api.stopTimer(); refresh(); win?.webContents.send('changed') } },
      { label: 'Lock now', enabled: lock.hasPin() && !lock.isLocked(), click: () => lock.lockNow() },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit() } }
    ]))
  }
  refresh(); tray.on('click', () => showMain())
  setInterval(refresh, 60_000)
  ipcMain.on('tray:refresh', refresh); ipcMain.on('tray:refresh', () => sync.touched())
}

/** Global shortcuts (editable in Settings). Returns which ones the OS accepted. */
function applyHotkeys(): { quick: boolean; timer: boolean; switch: boolean } {
  globalShortcut.unregisterAll()
  const st = api.getSettings(); const q = st.hotkey_quick || 'Control+Alt+L', t = st.hotkey_timer || 'Control+Alt+T', w = st.hotkey_switch || 'Control+Alt+S'
  const reg = (acc: string, fn: () => void) => { try { return globalShortcut.register(acc, fn) } catch { return false } }
  return { quick: reg(q, showQuick), timer: reg(t, toggleTimerKey), switch: reg(w, showSwitch) }
}
function toggleTimerKey() {
  if (lock.isLocked()) { showMain(); return }
  const r = api.toggleTimer(); ipcMain.emit('tray:refresh'); broadcast('changed')
  if (Notification.isSupported()) new Notification({ title: 'Timesheets', body: r.action === 'started' ? `Timer started: ${r.title}` : r.action === 'stopped' ? `Timer stopped: ${r.title}` : 'Nothing to continue yet. Log something first.', silent: true }).show()
}
const RUNNING_DOT = (() => {   // 16x16 green dot (BGRA) for the taskbar overlay while a timer runs
  const n = 16, b = Buffer.alloc(n * n * 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d <= 7) { const i = (y * n + x) * 4; b[i] = 0x8e; b[i + 1] = 0xcf; b[i + 2] = 0x3e; b[i + 3] = 255 } }
  return nativeImage.createFromBitmap(b, { width: n, height: n })
})()

/** Not in Documents: Windows often syncs that folder to OneDrive, and this log is meant to stay on this PC. */
const backupDir = () => api.getSettings().backup_dir?.trim() || join(app.getPath('home'), 'TimesheetsBackups')
let backupWarned = false
function autoBackup() {
  try { backupTo(backupDir()); backupWarned = false } catch (e) {
    console.error('backup', e)
    if (!backupWarned && Notification.isSupported()) new Notification({ title: 'Timesheets backup failed', body: 'Check the backup folder in Settings, Data & backup.' }).show()
    backupWarned = true
  }
}

// ---- the same data on the website (syncClient.ts). The sign-in key is kept apart from the data, encrypted by Windows for this user.
let sync: SyncClient
const linkFile = () => join(app.getPath('userData'), 'sync.json')
function startSync() {
  sync = new SyncClient({
    load: () => { try { if (!existsSync(linkFile())) return null; const { key, ...l } = JSON.parse(readFileSync(linkFile(), 'utf8')); let token: string | undefined; try { token = key ? safeStorage.decryptString(Buffer.from(key, 'base64')) : undefined } catch { /* other Windows user: sign in again */ } return { ...l, token } as Link } catch { return null } },
    save: l => { if (!l) return rmSync(linkFile(), { force: true }); const { token, ...rest } = l; writeFileSync(linkFile(), JSON.stringify({ ...rest, ...(token && safeStorage.isEncryptionAvailable() && { key: safeStorage.encryptString(token).toString('base64') }) })) },
    backup: () => backupTo(backupDir(), 'before-connect'),
    onStatus: s => broadcast('sync-status', s),
    onData: () => { broadcast('changed'); ipcMain.emit('tray:refresh') }
  })
  sync.start()
}

function registerIpc() {
  ipcMain.handle('sync:status', guard(() => sync.info()))
  ipcMain.handle('sync:connect', guard((_e, url: string, email: string, pw: string) => sync.connect(String(url ?? ''), String(email ?? '').trim(), String(pw ?? ''))))
  ipcMain.handle('sync:disconnect', guard(() => sync.disconnect()))
  ipcMain.handle('sync:now', guard(() => sync.now().then(() => sync.info())))
  // Whitelist: only exported functions of api.ts are callable by name.
  ipcMain.handle('api', (_e, name: string, ...args: unknown[]) => {
    if (lock.isLocked()) throw new Error('LOCKED')
    const fn = (api as Record<string, unknown>)[name]
    if (typeof fn !== 'function') throw new Error(`Unknown api: ${name}`)
    const r = fn(...args)
    if (!isReadCall(name)) {   // any write -> refresh all windows
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('changed')); ipcMain.emit('tray:refresh')
    }
    return r
  })
  ipcMain.handle('export:save', guard(async (_e, defaultName: string, content: string) => {
    const r = await dialog.showSaveDialog({ defaultPath: defaultName }); if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, content, 'utf8'); return r.filePath
  }))
  ipcMain.handle('export:pdf', guard(async (e, name: string) => {
    const r = await dialog.showSaveDialog({ defaultPath: String(name ?? 'report.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] }); if (r.canceled || !r.filePath || lock.isLocked()) return null
    const w = BrowserWindow.fromWebContents(e.sender), was = w?.getBackgroundColor(); w?.setBackgroundColor('#ffffff')      // the window's own colour would fill the page margins
    try { writeFileSync(r.filePath, await e.sender.printToPDF({ printBackground: true, preferCSSPageSize: true })) } finally { if (was) w?.setBackgroundColor(was) }
    return r.filePath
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
  ipcMain.handle('backup:now', guard(() => backupTo(backupDir())))
  ipcMain.handle('backup:status', guard(() => ({ dir: backupDir(), last: lastBackup(backupDir()) })))
  ipcMain.handle('backup:restore', guard(async () => {
    const r = await dialog.showOpenDialog({ title: 'Choose a backup', defaultPath: backupDir(), filters: [{ name: 'Timesheets backup', extensions: ['db'] }], properties: ['openFile'] })
    if (r.canceled) return null
    checkBackup(r.filePaths[0])
    const ok = await dialog.showMessageBox({ type: 'warning', buttons: ['Cancel', 'Restore'], defaultId: 0, cancelId: 0, message: 'Replace everything in Timesheets with this backup?', detail: `${r.filePaths[0]}\n\nYour current data is saved in the backup folder first.` })
    if (ok.response !== 1 || lock.isLocked()) return null
    void sync.disconnect(true)      // else the website would undo the restore
    const safety = restoreFrom(r.filePaths[0], dbPath(), backupDir())
    lock.initLock(); applyHotkeys(); broadcast('lock-changed', lock.isLocked()); broadcast('changed'); ipcMain.emit('tray:refresh')
    return safety
  }))
  ipcMain.handle('notify:test', guard(() => new Promise(res => {
    // Resolves with whether Windows accepted the toast. Fails when the app has no Start-menu shortcut/AppUserModelID (e.g. unpacked dev copy).
    let done = false; const fin = (r: { ok: boolean; error?: string }) => { if (!done) { done = true; res(r) } }
    if (!Notification.isSupported()) return fin({ ok: false, error: 'Notifications are not supported here' })
    const n = new Notification({ title: 'Timesheets', body: 'Test reminder. If you can see this, reminders work.' })
    n.on('show', () => fin({ ok: true })); n.on('failed', (_e, err) => fin({ ok: false, error: String(err) }))
    n.show(); setTimeout(() => fin({ ok: false, error: 'Windows did not confirm it. Check Focus Assist / notification settings, and use the installed app.' }), 4000)
  })))
  ipcMain.handle('quick:close', () => { quick?.hide() })
  ipcMain.handle('switch:close', () => { switcher?.hide() })
  ipcMain.handle('switch:open', () => showSwitch())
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
    return voice.transcribe(samples, m, s.voice_vocab ?? '', s.voice_lang ?? '')
  }))
  if (process.argv.includes('--ts-test-hooks')) ipcMain.handle('test:reminder', () => { broadcast('reminder-fired', [{ id: 1, kind: 'log_nudge', label: 'Time to log what you did' }]); return true })
  ipcMain.handle('hotkeys:apply', guard(() => applyHotkeys()))
  ipcMain.handle('autostart:get', () => app.getLoginItemSettings().openAtLogin)
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.personal.timesheets')
  // Microphone: allowed for this app's own pages only, audio only (never camera/screen); every other permission is denied.
  const own = (u: string) => u.startsWith('file://') || (!!process.env['ELECTRON_RENDERER_URL'] && u.startsWith(process.env['ELECTRON_RENDERER_URL']))
  const audioOnly = (d: any) => !d?.mediaTypes || (d.mediaTypes.length > 0 && d.mediaTypes.every((t: string) => t === 'audio'))
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(perm === 'media' && own(wc.getURL()) && audioOnly(d)))
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin, d) => perm === 'media' && own(origin || wc?.getURL() || '') && audioOnly(d))
  openDb(dbPath()); startSync()
  lock.initLock(); lock.onLockChange(l => { broadcast('lock-changed', l); ipcMain.emit('tray:refresh') })
  registerIpc()
  buildTray()
  showMain()
  applyHotkeys()
  const run = () => { try { tick(rule => showMain(rule.kind === 'checkin' || rule.kind === 'checkout' ? 'today' : rule.kind === 'weekly_review' ? 'reviews' : 'today'), due => broadcast('reminder-fired', due.map(r => ({ id: r.id, kind: r.kind, label: r.label })))) } catch (e) { console.error('tick', e) } }
  const purge = () => { try { api.purgeTrash(30) } catch (e) { console.error('purge', e) } }   // trash keeps deleted entries 30 days
  purge(); setInterval(purge, 24 * 3600_000)
  setInterval(run, 30_000); setTimeout(run, 3_000)
  // away detection: when the user returns after a long idle/lock/sleep, bring the app forward and ask what to do with that time
  initIdle(seconds => {
    broadcast('idle-away'); showMain()
    if (Notification.isSupported()) { const n = new Notification({ title: 'Welcome back', body: `You were away for ${fmtDur(seconds)}. Choose what to do with that time.` }); n.on('click', () => showMain()); n.show() }
  })
  powerMonitor.on('resume', () => sync.now()); powerMonitor.on('resume', run); powerMonitor.on('unlock-screen', run); powerMonitor.on('lock-screen', () => lock.lockNow())
  // automatic backup: shortly after start, then hourly, because the app can stay in the tray for weeks (one file per day)
  setTimeout(autoBackup, 20_000); setInterval(autoBackup, 3600_000)
})
app.on('before-quit', () => { quitting = true; sync?.stop() })
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => { /* stay alive in tray */ })
