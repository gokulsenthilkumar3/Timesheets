import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createApp, Options } from './app'
import { connect, withDb } from '../main/db'
import * as api from '../main/api'
import { Accounts } from './accounts'

let dir: string, base: string, stop: () => Promise<void>
async function start(o: Partial<Options> = {}) { const a = createApp({ dataDir: join(dir, 'data'), ...o }); await new Promise<void>(ok => a.server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${(a.server.address() as any).port}`; stop = a.close }
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ts-web-')) })
afterEach(async () => { await stop(); rmSync(dir, { recursive: true, force: true }) })

type Res = { status: number; body: any; cookie: string; headers: Headers }
async function post(path: string, data: unknown, cookie = '', headers: Record<string, string> = {}): Promise<Res> {
  const raw = data instanceof Uint8Array
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', cookie, ...headers }, body: raw ? data as any : JSON.stringify(data) })
  return { status: r.status, body: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') ?? '').split(';')[0], headers: r.headers }
}
const PW = 'correct horse battery'
const join_ = (email: string, timezone = 'Asia/Kolkata', extra = {}, h = {}) => post('/api/signup', { email, password: PW, timezone, ...extra }, '', h)
const call = async (c: string, name: string, ...args: unknown[]) => { const r = await post('/api/call', { name, args }, c); if (r.status !== 200) throw new Error(`${r.status} ${r.body.error}`); return r.body.result }

describe('accounts', () => {
  it('only the first account can be created, unless sign-up is opened', async () => {
    await start(); const a = await join_('me@example.com'); expect(a.status).toBe(200)
    expect((await join_('other@example.com')).status).toBe(403)
    expect(a.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/)
    expect((await (await fetch(base + '/api/me', { headers: { cookie: a.cookie } })).json())).toEqual({ user: { email: 'me@example.com', timezone: 'Asia/Kolkata' }, signup: 'closed' })
  })
  it('from another computer the first account needs the setup code', async () => {
    await start({ setupCode: '123456', proxy: true }); const h = { 'x-forwarded-for': '203.0.113.9' }
    expect((await join_('a@example.com', 'UTC', {}, h)).status).toBe(403); expect((await join_('a@example.com', 'UTC', { code: '000000' }, h)).status).toBe(403)
    expect((await join_('a@example.com', 'UTC', { code: '123456' }, h)).status).toBe(200)
  })
  it('without a setup code nobody else can grab the first account', async () => { await start({ proxy: true }); expect((await join_('a@example.com')).status).toBe(403) })
  it('rejects weak passwords, bad emails and unknown time zones', async () => {
    await start(); expect((await post('/api/signup', { email: 'a@example.com', password: 'short', timezone: 'UTC' })).status).toBe(400)
    expect((await join_('nope')).status).toBe(400); expect((await join_('a@example.com', 'Mars/Base')).status).toBe(400)
  })
  it('wrong passwords are refused, then slowed down; passwords and tokens are not stored readable', async () => {
    await start(); const a = await join_('me@example.com')
    for (let i = 0; i < 5; i++) expect((await post('/api/login', { email: 'me@example.com', password: 'wrong' })).status).toBe(401)
    expect((await post('/api/login', { email: 'me@example.com', password: PW })).status).toBe(429)
    const raw = ['accounts.db', 'accounts.db-wal'].map(f => readFileSync(join(dir, 'data', f)).toString('latin1')).join('')
    expect(raw).toContain('me@example.com'); expect(raw).not.toContain(PW); expect(raw).not.toContain(a.cookie.split('=')[1])
  })
  it('online: secure cookie, and guessing from one address does not lock out another', async () => {
    await start({ https: true, proxy: true, ipHeader: 'fly-client-ip', setupCode: 'a-long-setup-code' }); const from = (ip: string) => ({ 'fly-client-ip': ip, 'x-forwarded-for': '1.1.1.1, 66.241.0.1' })
    const r = await join_('me@example.com', 'UTC', { code: 'a-long-setup-code' }, from('203.0.113.1')); expect(r.headers.get('set-cookie')).toMatch(/; Secure/); expect(r.headers.get('strict-transport-security')).toBeTruthy()
    for (let i = 0; i < 6; i++) await post('/api/login', { email: 'me@example.com', password: 'wrong' }, '', from('198.51.100.7'))
    expect((await post('/api/login', { email: 'me@example.com', password: PW }, '', from('198.51.100.7'))).status).toBe(429)
    expect((await post('/api/login', { email: 'me@example.com', password: PW }, '', from('203.0.113.1'))).status).toBe(200)
  })
  it('tasks: kept apart per account, and included in a backup that is brought in', async () => {
    await start({ openSignup: true }); const a = (await join_('a@example.com')).cookie, b = (await join_('b@example.com')).cookie
    const t = await call(a, 'saveTask', { title: 'Plan', tags: ['x'], subtasks: [{ title: 's' }] }); await call(a, 'saveEntry', { title: 'Plan', minutes: 30, task_id: t.id }); await call(a, 'saveComment', t.id, 'hello'); await call(a, 'addTaskFile', t.id, 'n.bin', Buffer.alloc(4_900_000, 7).toString('base64')); expect((await call(b, 'listTasks')).tasks).toEqual([])
    const file = await (await fetch(base + '/api/export', { headers: { cookie: a } })).arrayBuffer(); const r = await fetch(base + '/api/import', { method: 'POST', headers: { cookie: b, origin: base, 'content-type': 'application/octet-stream' }, body: file }); expect(r.status).toBe(200)
    expect((await call(b, 'listTasks')).tasks[0]).toMatchObject({ title: 'Plan', tags: ['x'], sub_total: 1, spent_sec: 1800, comments: 1, files: 1 }); const f = (await call(b, 'listTaskExtras', t.id)).files[0]; expect(Buffer.from((await call(b, 'getTaskFile', f.id)).data, 'base64').equals(Buffer.alloc(4_900_000, 7))).toBe(true)
  })
  it('a forgotten password can be reset on the server while it runs', async () => {
    await start(); const a = (await join_('me@example.com')).cookie; const x = new Accounts(join(dir, 'data', 'accounts.db')); const next = await x.resetPassword('me@example.com'); await expect(x.resetPassword('no@example.com')).rejects.toThrow('No account'); x.close()
    await expect(call(a, 'today')).rejects.toThrow('401'); expect((await post('/api/login', { email: 'me@example.com', password: PW })).status).toBe(401); expect((await post('/api/login', { email: 'me@example.com', password: next })).status).toBe(200)
  })
  it('signing out ends the session; a new password signs out the other devices', async () => {
    await start(); const a = (await join_('me@example.com')).cookie, b = (await post('/api/login', { email: 'ME@example.com ', password: PW })).cookie
    expect((await post('/api/password', { current: 'nope', next: 'another long one' }, a)).status).toBe(400)
    expect((await post('/api/password', { current: PW, next: 'another long one' }, a)).status).toBe(200)
    await expect(call(b, 'today')).rejects.toThrow('401'); await call(a, 'today')
    await post('/api/logout', {}, a); await expect(call(a, 'today')).rejects.toThrow('401')
  })
})

describe('data', () => {
  it('two accounts never see each other', async () => {
    await start({ openSignup: true }); const a = (await join_('a@example.com')).cookie, b = (await join_('b@example.com')).cookie
    const e = await call(a, 'saveEntry', { title: 'secret of A', minutes: 30, project: 'PA' })
    expect((await call(b, 'listEntries', {}))).toEqual([]); expect((await call(b, 'lists')).projects).toEqual([])
    await call(b, 'deleteEntry', e.id); expect((await call(a, 'listEntries', {}))[0].title).toBe('secret of A')
    await Promise.all(Array.from({ length: 40 }, (_, i) => call(i % 2 ? a : b, 'saveEntry', { title: i % 2 ? 'A' : 'B', minutes: 1 })))
    expect(new Set((await call(a, 'listEntries', {})).map((x: any) => x.title))).toEqual(new Set(['A', 'secret of A'])); expect(new Set((await call(b, 'listEntries', {})).map((x: any) => x.title))).toEqual(new Set(['B']))
  })
  it("uses the account's own time zone, not the server's", async () => {
    await start({ openSignup: true }); const before = process.env.TZ
    const k = (await join_('k@example.com', 'Pacific/Kiritimati')).cookie, h = (await join_('h@example.com', 'Pacific/Pago_Pago')).cookie      // always 25 hours apart: never the same date
    const [x, y] = [(await call(k, 'today')).date, (await call(h, 'today')).date]; expect(x > y).toBe(true)
    await post('/api/timezone', { timezone: 'Pacific/Pago_Pago' }, k); expect((await call(k, 'today')).date).toBe(y); expect(process.env.TZ).toBe(before)
  })
  it('refuses strangers, internal functions, other sites and oversized or odd requests', async () => {
    await start(); expect((await post('/api/call', { name: 'today' })).status).toBe(401); expect((await fetch(base + '/api/export')).status).toBe(401)
    const a = (await join_('a@example.com')).cookie
    for (const n of ['purgeTrash', 'isRealDate', 'constructor', '__proto__', 'nope']) await expect(call(a, n)).rejects.toThrow('404')
    expect((await post('/api/call', { name: 'today' }, a, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post('/api/call', { name: 'today' }, a, { 'content-type': 'text/plain' })).status).toBe(415)
    await expect(call(a, 'saveEntry', { title: { evil: 1 } })).rejects.toThrow('400'); await expect(call(a, 'setSetting', 'pin_hash', 'x')).rejects.toThrow('Protected')
    expect((await post('/api/call', { name: 'saveEntry', args: ['x'.repeat(2_100_000)] }, a).catch(() => ({ status: 413 }))).status).toBe(413)
    expect((await call(a, 'today')).entries).toEqual([])      // still fine afterwards
  })
  it('serves only the built files', async () => {
    const web = join(dir, 'web'); mkdirSync(join(web, 'assets'), { recursive: true }); writeFileSync(join(web, 'index.html'), 'home'); writeFileSync(join(web, 'assets/a.js'), '1')
    await start({ webDir: web }); const r = await fetch(base + '/'); expect(await r.text()).toBe('home'); expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    const raw = (p: string) => new Promise<number>(ok => request(base, { path: p }, x => { x.resume(); ok(x.statusCode!) }).end())
    for (const p of ['/../data/accounts.db', '/..%2fdata%2faccounts.db', '/assets/..\\..\\data\\accounts.db', '/data/accounts.db']) expect(await raw(p), p).toBe(404)
  })
  it('a change on one device is announced to the others, not to the sender', async () => {
    await start(); const a = (await join_('a@example.com')).cookie; const ac = new AbortController()
    const listen = async (client: string) => { const r = await fetch(`${base}/api/events?client=${client}`, { headers: { cookie: a }, signal: ac.signal }); const got = { text: '' }; (async () => { try { for await (const c of r.body as any) got.text += Buffer.from(c).toString() } catch { /* closed */ } })(); return got }
    const phone = await listen('phone'), laptop = await listen('laptop')
    await post('/api/call', { name: 'startTimer', args: [{ title: 'x' }] }, a, { 'x-client': 'laptop' }); await vi.waitFor(() => expect(phone.text).toContain('event: changed')); expect(laptop.text).not.toContain('changed')
    await post('/api/logout-all', {}, a, { 'x-client': 'laptop' }); await vi.waitFor(() => expect(phone.text).toContain('signedout')); ac.abort()
  })
  it('moves data from the desktop app and back, without device-only settings', async () => {
    const f = join(dir, 'desk.db'); const d = connect(f)
    withDb(d, () => { api.saveEntry({ title: 'From desktop', minutes: 45, project: 'P', tags: ['t'], is_achievement: true }); api.setSetting('backup_dir', 'C:/x'); api.setSetting('target_hours_per_day', '7') })
    d.exec("INSERT INTO setting VALUES ('pin_hash','zzz')"); d.exec('CREATE TABLE evil(x)'); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close()
    await start(); const a = (await join_('a@example.com')).cookie; await call(a, 'saveEntry', { title: 'replaced', minutes: 1 })
    expect((await post('/api/import', readFileSync(f), a)).body).toEqual({ entries: 1 })
    const l = await call(a, 'listEntries', { q: 'desktop' }); expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ title: 'From desktop', tags: 't', project: 'P', minutes: 45 })
    const s = await call(a, 'getSettings'); expect(s.target_hours_per_day).toBe('7'); expect(s.backup_dir).toBeUndefined()
    const out = join(dir, 'out.db'); writeFileSync(out, Buffer.from(await (await fetch(base + '/api/export', { headers: { cookie: a } })).arrayBuffer()))
    const o = new DatabaseSync(out, { readOnly: true }); expect((o.prepare('SELECT title FROM entry').all() as any[]).map(r => r.title)).toEqual(['From desktop'])
    expect(o.prepare("SELECT name FROM sqlite_master WHERE name='evil'").get()).toBeUndefined(); expect(o.prepare("SELECT 1 FROM setting WHERE key='pin_hash'").get()).toBeUndefined(); o.close()
    expect((await post('/api/import', Buffer.from('garbage '.repeat(200)), a)).status).toBe(400); expect(await call(a, 'listEntries', {})).toHaveLength(1)
    const id = readdirSync(join(dir, 'data/users'))[0]; expect(readdirSync(join(dir, 'data/backups', id)).some(x => x.startsWith('before-import-'))).toBe(true); expect(readdirSync(join(dir, 'data')).some(x => x.startsWith('tmp-'))).toBe(false)
  })
  it('data and sign-in survive a restart, and a backup is written on the way down', async () => {
    await start(); const a = (await join_('a@example.com')).cookie; await call(a, 'saveEntry', { title: 'kept', minutes: 5 }); await stop()
    const id = readdirSync(join(dir, 'data/users'))[0]; expect(readdirSync(join(dir, 'data/backups', id))[0]).toMatch(/^timesheets-.*\.db$/)
    await start(); expect((await call(a, 'listEntries', {}))[0].title).toBe('kept')
  })
})
