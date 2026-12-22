import { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut, powerMonitor, dialog, shell } from 'electron'
import { join } from 'node:path'
import { writeFileSync, readFileSync, copyFileSync, mkdirSync, readdirSync, unlinkSync, existsSync } from 'node:fs'
import { openDb, dbPath, getDb } from './db'
import * as api from './api'
import { tick } from './scheduler'

let win: BrowserWindow | null = null
let quick: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => showMain())

function load(w: BrowserWindow, hash = '') {
  if (process.env['ELECTRON_RENDERER_URL']) w.loadURL(process.env['ELECTRON_RENDERER_URL'] + hash)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { hash: hash.replace('#', '') })
}
function makeWindow(opts: Electron.BrowserWindowConstructorOptions, hash = ''): BrowserWindow {
  const w = new BrowserWindow({
    show: false, backgroundColor: '#0f1115', autoHideMenuBar: true,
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
  if (!win || win.isDestroyed()) {
    win = makeWindow({ width: 1100, height: 760, title: 'Timesheets' })
    win.on('close', e => { if (!quitting) { e.preventDefault(); win!.hide() } }) // keep running in tray for reminders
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
  const icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAMklEQVR4nGNgGAXDAfxnYGD4T4rm/0wMDAz/GUjUPOoBkgFJmkc9QDIgSfOoB0gGJGkGAEPYAAEBiqvOAAAAAElFTkSuQmCC')
  tray = new Tray(icon)
  tray.setToolTip('Timesheets')
  const refresh = () => {
    const t = api.today()
    tray!.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Timesheets', click: () => showMain() },
      { label: 'Quick add…  (Ctrl+Alt+L)', click: showQuick },
      { type: 'separator' },
      { label: t.day?.checkin_at ? 'Check in (done)' : 'Check in', enabled: !t.day?.checkin_at, click: () => { api.checkIn(); refresh(); win?.webContents.send('changed') } },
      { label: 'Check out', enabled: !!t.day?.checkin_at && !t.day?.checkout_at, click: () => { api.checkOut(); refresh(); win?.webContents.send('changed') } },
      { label: t.onBreak ? 'End break' : 'Start break', enabled: !!t.day?.checkin_at && !t.day?.checkout_at, click: () => { t.onBreak ? api.endBreak() : api.startBreak(); refresh(); win?.webContents.send('changed') } },
      { label: t.running ? `Stop timer (${t.running.title})` : 'No timer running', enabled: !!t.running, click: () => { api.stopTimer(); refresh(); win?.webContents.send('changed') } },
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
    const fn = (api as Record<string, unknown>)[name]
    if (typeof fn !== 'function') throw new Error(`Unknown api: ${name}`)
    const r = fn(...args)
    if (['checkIn', 'checkOut', 'startBreak', 'endBreak', 'startTimer', 'stopTimer', 'saveEntry', 'deleteEntry'].includes(name)) {
      BrowserWindow.getAllWindows().forEach(w => w.webContents.send('changed')); ipcMain.emit('tray:refresh')
    }
    return r
  })
  ipcMain.handle('export:save', async (_e, defaultName: string, content: string) => {
    const r = await dialog.showSaveDialog({ defaultPath: defaultName }); if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, content, 'utf8'); return r.filePath
  })
  ipcMain.handle('import:csv', async () => {
    const r = await dialog.showOpenDialog({ filters: [{ name: 'CSV', extensions: ['csv'] }], properties: ['openFile'] })
    if (r.canceled) return 0
    return api.importLegacyCsv(readFileSync(r.filePaths[0], 'utf8'))
  })
  ipcMain.handle('backup:now', () => backup())
  ipcMain.handle('quick:close', () => { quick?.hide() })
  ipcMain.handle('autostart:set', (_e, on: boolean) => { app.setLoginItemSettings({ openAtLogin: on }); return app.getLoginItemSettings().openAtLogin })
  ipcMain.handle('autostart:get', () => app.getLoginItemSettings().openAtLogin)
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.personal.timesheets')
  openDb(dbPath())
  registerIpc()
  buildTray()
  showMain()
  globalShortcut.register('Control+Alt+L', showQuick)
  const run = () => { try { tick(rule => showMain(rule.kind === 'checkin' || rule.kind === 'checkout' ? 'today' : rule.kind === 'weekly_review' ? 'reviews' : 'today')) } catch (e) { console.error('tick', e) } }
  setInterval(run, 30_000); setTimeout(run, 3_000)
  powerMonitor.on('resume', run); powerMonitor.on('unlock-screen', run)
  // daily automatic backup, shortly after start
  setTimeout(() => { try { backup() } catch (e) { console.error('backup', e) } }, 20_000)
})
app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => { /* stay alive in tray */ })
