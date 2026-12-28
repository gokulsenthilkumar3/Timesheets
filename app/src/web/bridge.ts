/** Gives the website the same `window.ts` the desktop app has, talking to the server instead of to Electron. */
type Cb = (...a: any[]) => void
const subs: Record<string, Set<Cb>> = {}
const on = (ev: string, cb: Cb) => { (subs[ev] ??= new Set()).add(cb); return () => { subs[ev].delete(cb) } }
const emit = (ev: string, ...a: unknown[]) => { for (const cb of [...(subs[ev] ?? [])]) cb(...a) }
const client = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')
const isRead = /^(get|list|today|day|insights|report|entries|entrySessions|weekGrid|missing|openDays|quickTasks)/      // like main/channels.ts

export interface Me { user: { email: string; timezone: string } | null; signup: 'open' | 'code' | 'closed' }

async function http(path: string, data?: unknown): Promise<any> {
  const raw = data instanceof Blob
  let r: Response
  try { r = await fetch('/api/' + path, data === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', 'x-client': client }, body: raw ? data : JSON.stringify(data) }) }
  catch { throw new Error('No connection to the server. Nothing was saved.') }
  const b = await r.json().catch(() => null)
  if (r.status === 401 && signedIn) { location.reload(); return new Promise(() => {}) }      // signed out elsewhere, or expired
  if (!r.ok) throw new Error(b?.error ?? `The server answered ${r.status}`)
  return b
}
const pick = (accept: string) => new Promise<File | null>(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => ok(i.files?.[0] ?? null); i.oncancel = () => ok(null); i.click() })
const download = (href: string, name = '') => { const a = document.createElement('a'); a.href = href; a.download = name; a.click() }

let signedIn = false
export const me = (): Promise<Me> => http('me')
export const login = (email: string, password: string) => http('login', { email, password })
export const signup = (email: string, password: string, code: string) => http('signup', { email, password, code, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })

/** After sign-in: open the live connection, so a change on one device shows on the others at once. */
export function start(u: NonNullable<Me['user']>) {
  signedIn = true; Object.assign(ts.web, u)
  let es: EventSource, lost = false
  const connect = () => {
    es = new EventSource('/api/events?client=' + client)
    es.onopen = () => { emit('online', true); if (lost) emit('changed'); lost = false }
    es.onerror = () => { lost = true; emit('online', false); if (es.readyState === EventSource.CLOSED) setTimeout(() => { me().then(m => (m.user ? connect() : location.reload())).catch(() => setTimeout(connect, 5000)) }, 3000) }
    es.addEventListener('changed', () => emit('changed')); es.addEventListener('signedout', () => location.reload())
    es.addEventListener('reminder', e => { const due = JSON.parse((e as MessageEvent).data); emit('reminder-fired', due)
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') try { new Notification('Timesheets', { body: due.map((d: any) => d.label ?? d.kind).join('\n'), icon: '/icon.png' }) } catch { /* phones allow this only from a service worker */ } })
  }
  connect()
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { emit('changed'); if (es.readyState === EventSource.CLOSED) connect() } })      // phones pause pages in the background
}
export const onOnline = (cb: (ok: boolean) => void) => on('online', cb)

const no = () => Promise.reject(new Error('Only in the desktop app'))
const ts = {
  web: {
    email: '', timezone: '',
    signOut: async (all: boolean) => { await http(all ? 'logout-all' : 'logout', {}); location.reload() },
    changePassword: async (current: string, next: string) => { await http('password', { current, next }) },
    setTimezone: async (timezone: string) => { await http('timezone', { timezone }) },
    importBackup: async () => { const f = await pick('.db'); if (!f) return null; const r = await http('import', f); emit('changed'); return r.entries as number },
    exportBackup: () => download('/api/export'),
    onSwitch: (cb: (open: boolean) => void) => on('switch', cb)
  },
  call: async (name: string, ...args: unknown[]) => { const r = await http('call', { name, args }); if (!isRead.test(name)) emit('changed'); return r.result },
  saveText: async (name: string, content: string) => { const u = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' })); download(u, name); setTimeout(() => URL.revokeObjectURL(u), 10_000); return name },
  savePdf: async (name: string) => { const t = document.title; document.title = name.replace(/\.pdf$/, ''); window.print(); document.title = t; return null },      // choose "Save as PDF" as the printer
  importCsv: async () => { const f = await pick('.csv'); return f ? ts.call('importLegacyCsv', await f.text()) : 0 },
  testNotification: no, backupNow: no, backupStatus: no, restoreBackup: no,
  closeQuick: async () => {}, closeSwitch: async () => emit('switch', false), openSwitch: async () => emit('switch', true),
  setAutostart: async () => false, getAutostart: async () => false, applyHotkeys: async () => ({ quick: true, timer: true, switch: true }),
  lockState: async () => ({ hasPin: false, locked: false, retryInMs: 0 }), unlock: async () => ({ ok: true }), lockNow: async () => false, setPin: no, removePin: no, setLockAfter: async () => false,
  voice: { status: no, install: no, remove: no, transcribe: no, onProgress: () => () => {} },
  testReminder: no, testIdle: no,
  onReminder: (cb: Cb) => on('reminder-fired', cb), onIdle: () => () => {}, onLockChanged: () => () => {},
  onChanged: (cb: Cb) => on('changed', cb), onNavigate: () => () => {}, onFocus: () => () => {}
}
window.ts = ts as unknown as Window['ts']
