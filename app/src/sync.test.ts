import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { closeDb, connect, getDb, openDb } from './main/db'
import * as api from './main/api'
import { cleanUrl, Link, SyncClient } from './main/syncClient'
import { DEVICE_SETTINGS } from './main/sync'
import { createApp } from './server/app'

let dir: string, port = 0, srv: ReturnType<typeof createApp> | null, cookie = ''
const PW = 'correct horse battery', base = () => `http://127.0.0.1:${port}`
async function up() { srv = createApp({ dataDir: join(dir, 'srv') }); await new Promise<void>(ok => srv!.server.listen(port, '127.0.0.1', ok)); port = (srv.server.address() as any).port }
async function down() { await srv?.close(); srv = null }
async function post(path: string, data: any) { const r = await fetch(base() + path, { method: 'POST', headers: { 'content-type': data instanceof Uint8Array ? 'application/octet-stream' : 'application/json', cookie }, body: data instanceof Uint8Array ? data as any : JSON.stringify(data) }); const c = r.headers.get('set-cookie')?.split(';')[0]; if (c) cookie = c; const b: any = await r.json(); if (!r.ok) throw new Error(b.error); return b }
const web = async (name: string, ...args: unknown[]) => (await post('/api/call', { name, args })).result
/** A PC: its own data file, opened while it is the one in use. Background syncing is off, so each test decides when to exchange. */
class PC {
  link: Link | null = null; c!: SyncClient; news = 0
  constructor(public name: string) { this.use(); this.c = new SyncClient({ load: () => this.link, save: l => { this.link = l }, backup: () => 'x', onData: () => { this.news++ }, pollMs: 1e9 }); (this.c as any).listen = async () => {} }
  use() { closeDb(); openDb(join(dir, this.name + '.db')); return this }
  join() { this.use(); return this.c.connect(base(), 'me@example.com', PW) }
  async sync() { this.use(); await this.c.now(); return this.c.info() }
}
const T = ['project', 'category', 'source', 'tag', 'task_status', 'reminder', 'work_day', 'task', 'subtask', 'task_comment', 'task_file', 'entry', 'entry_span', 'day_break', 'task_tag', 'entry_tag', 'review_note', 'setting']
const dump = (d: DatabaseSync) => Object.fromEntries(T.map(t => [t, (d.prepare(`SELECT * FROM ${t}`).all() as any[]).filter(r => t !== 'setting' || !DEVICE_SETTINGS.test(r.key)).map(r => JSON.stringify(r)).sort()]))
async function serverDump() { const r = await fetch(base() + '/api/export', { headers: { cookie } }); const f = join(dir, `e${Date.now()}${Math.random()}.db`); (await import('node:fs')).writeFileSync(f, Buffer.from(await r.arrayBuffer())); const d = connect(f); const x = dump(d); d.close(); return x }
const same = async (...pcs: PC[]) => { const s = await serverDump(); for (const p of pcs) { p.use(); expect(dump(getDb())).toEqual(s); expect(getDb().prepare('PRAGMA foreign_key_check').all()).toEqual([]) } }
const log = (title: string, x: any = {}) => api.saveEntry({ title, minutes: 30, ...x } as any)
const tasks = () => api.listTasks().tasks as any[]
const titles = () => tasks().map((t: any) => t.title).sort()

beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'ts-sync-')); port = 0; cookie = ''; await up(); await post('/api/signup', { email: 'me@example.com', password: PW, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
afterEach(async () => { vi.restoreAllMocks(); await down(); closeDb(); rmSync(dir, { recursive: true, force: true }) })

describe('connecting', () => {
  it('an empty account takes over everything of the PC, including its settings', async () => {
    const a = new PC('a'); log('Old work', { project: 'Tracker', tags: ['x'] }); api.saveTask({ title: 'Plan', project: 'Tracker', tags: ['x'], subtasks: [{ title: 's1' }] } as any); api.setSetting('target_hours_per_day', '6'); api.setSetting('backup_dir', 'D:/mine')
    await a.join(); await same(a); expect((await web('getSettings')).target_hours_per_day).toBe('6'); expect((await web('getSettings')).backup_dir).toBeUndefined(); expect(api.getSettings().backup_dir).toBe('D:/mine')
    expect(((await web('listTasks')).tasks).map((t: any) => [t.title, t.project])).toEqual([['Plan', 'Tracker']])
  })
  it('joins two different sets without losing or doubling anything, and connecting again changes nothing', async () => {
    await web('saveTask', { title: 'From web', project: 'Tracker', tags: ['x'] }); await web('saveEntry', { title: 'Web work', minutes: 10, project: 'Tracker' })
    const a = new PC('a'); log('PC work', { project: 'Tracker' }); api.saveTask({ title: 'From PC', project: 'Tracker', tags: ['x', 'y'] } as any); const b = new PC('b'); log('Second PC', { project: 'Other' })
    await a.join(); await b.join(); await a.sync(); expect(titles()).toEqual(['From PC', 'From web']); expect(api.lists().projects.map((p: any) => p.name).sort()).toEqual(['Other', 'Tracker']); await a.sync(); await b.sync()
    await same(a, b); a.use(); await a.c.disconnect(); log('While off'); await a.join(); await b.sync(); await same(a, b); expect((await web('listEntries')).filter((e: any) => e.title === 'PC work')).toHaveLength(1)
  })
  it('the same data on both sides (a restored copy) is not doubled', async () => {
    const a = new PC('a'); log('Shared', { tags: ['x'] }); api.saveTask({ title: 'T', subtasks: [{ title: 's' }] } as any); api.saveComment(tasks()[0].id, 'hello'); const file = join(dir, 'copy.db'); getDb().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`)
    await post('/api/import', (await import('node:fs')).readFileSync(file)); await a.join(); await same(a)
    const s = await serverDump(); for (const [t, n] of [['entry', 1], ['entry_tag', 1], ['task', 1], ['subtask', 1], ['task_comment', 1]] as const) expect([t, s[t].length]).toEqual([t, n])
  })
  it('a wrong password or address leaves the PC alone', async () => { const a = new PC('a'); log('Mine'); const before = dump(getDb()); await expect(a.c.connect(base(), 'me@example.com', 'wrong')).rejects.toThrow('Wrong email or password'); await expect(a.c.connect('http://127.0.0.1:9', 'a', 'b')).rejects.toThrow('can not be reached'); expect(dump(getDb())).toEqual(before) })
  it('a password is never sent over an open connection on the internet', () => { expect(cleanUrl('localhost:4820')).toBe('http://localhost:4820'); expect(cleanUrl('http://192.168.1.5:4820/x')).toBe('http://192.168.1.5:4820'); expect(cleanUrl('work.example.com')).toBe('https://work.example.com'); for (const x of ['http://work.example.com', 'http://10.evil.com', 'http://127.0.0.1.evil.com', 'ftp://x']) expect(() => cleanUrl(x)).toThrow() })
})

describe('exchanging', () => {
  it('goes both ways: new, changed, deleted, files', async () => {
    const a = new PC('a'); await a.join(); const id = api.saveTask({ title: 'One' } as any) as any; const tid = tasks()[0].id; void id
    api.addTaskFile(tid, 'a.bin', Buffer.from([0, 1, 255]).toString('base64')); await a.sync(); const w = (await web('listTasks')).tasks[0]; expect(w.title).toBe('One')
    await web('saveTask', { id: w.id, title: 'One, renamed' }); await web('saveTask', { title: 'Two' }); await a.sync(); expect(titles()).toEqual(['One, renamed', 'Two']); await same(a)
    api.deleteTasks([tid]); await a.sync(); expect(((await web('listTasks')).tasks).map((t: any) => t.title)).toEqual(['Two']); await same(a)
  })
  it('works offline and catches up; different fields of one task both survive', async () => {
    const a = new PC('a'); await a.join(); api.saveTask({ title: 'T' } as any); await a.sync(); const t = tasks()[0]
    await web('saveTask', { id: t.id, title: 'T', notes: 'from web' }); await down(); a.use(); api.saveTask({ id: t.id, title: 'T', priority: 3 } as any); log('Offline work')
    expect((await a.sync())).toMatchObject({ state: 'offline' }); expect(a.c.info().pending).toBeGreaterThan(0)
    await up(); expect(await a.sync()).toMatchObject({ state: 'ok', pending: 0 }); expect(tasks()[0]).toMatchObject({ notes: 'from web', priority: 3 }); await same(a)
  })
  it('saving the whole task on two devices does not double its subtasks or bring back a removed tag', async () => {
    const a = new PC('a'); await a.join(); api.saveTask({ title: 'T', tags: ['x', 'y'], subtasks: [{ title: 's1' }, { title: 's2' }] } as any); await a.sync(); const id = tasks()[0].id
    await web('saveTask', { id, title: 'T', tags: ['x'], subtasks: [{ title: 's1', is_done: 1 }, { title: 's2' }] }); a.use(); api.saveTask({ id, title: 'T', notes: 'n', tags: ['x', 'y', 'z'], subtasks: [{ title: 's1' }, { title: 's2' }, { title: 's3' }] } as any); await a.sync()
    const t = api.getTask(id) as any; expect(t.subtasks.map((s: any) => [s.title, s.is_done])).toEqual([['s1', 1], ['s2', 0], ['s3', 0]]); expect([...t.tags].sort()).toEqual(['x', 'z']); await same(a)
  })
  it('the same project and day made on two PCs become one', async () => {
    const a = new PC('a'), b = new PC('b'); await a.join(); await b.join(); a.use(); api.checkIn(); log('A', { project: 'New' }); b.use(); api.checkIn(); log('B', { project: 'New' })
    await a.sync(); await b.sync(); await a.sync(); await same(a, b); expect(api.lists().projects.filter((p: any) => p.name === 'New')).toHaveLength(1); expect(getDb().prepare('SELECT COUNT(*) c FROM work_day').get()).toEqual({ c: 1 })
  })
  it('only one focus timer runs: the later start wins and no time is counted twice', async () => {
    const a = new PC('a'), b = new PC('b'); await a.join(); await b.join(); const run = (title: string) => { api.checkIn(); api.startTimer({ title } as any) }
    a.use(); run('First'); await new Promise(r => setTimeout(r, 1100)); b.use(); run('Second'); await b.sync(); await a.sync(); await b.sync(); await a.sync()
    expect(api.today().running?.title).toBe('Second'); expect(getDb().prepare('SELECT COUNT(*) c FROM entry_span WHERE end_at IS NULL').get()).toEqual({ c: 1 }); await same(a, b)
  })
  it('a deleted task stays deleted when another PC adds to it', async () => {
    const a = new PC('a'), b = new PC('b'); await a.join(); api.saveTask({ title: 'Gone' } as any); await a.sync(); await b.join(); const id = tasks()[0].id
    a.use(); getDb().prepare('DELETE FROM task WHERE id=?').run(id); await a.sync(); b.use(); api.saveComment(id, 'late'); await b.sync(); await a.sync(); await same(a, b); expect(titles()).toEqual([])
  })
  it('an answer that got lost is repeated without doubling', async () => {
    const a = new PC('a'); await a.join(); log('Once', { project: 'P' }); const real = globalThis.fetch; vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (...x) => { await real(...x); throw new Error('cut') })
    expect((await a.sync()).state).toBe('offline'); expect((await a.sync()).state).toBe('ok'); expect(await web('listEntries')).toHaveLength(1); await same(a)
  })
  it('stops when the website data was replaced, and can be joined again', async () => {
    const a = new PC('a'); await a.join(); log('Mine'); await a.sync(); const f = join(dir, 'other.db'); connect(f).close(); await post('/api/import', (await import('node:fs')).readFileSync(f))
    log('More'); expect((await a.sync()).state).toBe('replaced'); expect((await a.join()).state).toBe('ok'); expect(await web('listEntries')).toHaveLength(2); await same(a)
  })
  it('asks to sign in again after "sign out everywhere", then simply goes on', async () => {
    const a = new PC('a'); await a.join(); await post('/api/logout-all', {}); log('Kept'); expect((await a.sync()).state).toBe('signin'); cookie = ''; await post('/api/login', { email: 'me@example.com', password: PW })
    const dev = (getDb().prepare("SELECT value v FROM sync_state WHERE key='device'").get() as any).v; expect((await a.join()).state).toBe('ok'); expect((getDb().prepare("SELECT value v FROM sync_state WHERE key='device'").get() as any).v).toBe(dev); await same(a)
  })
  it.each(process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : [7])('random work on two PCs and the website always ends the same everywhere (%i)', async start => {
    let seed = start; const r = (n: number) => Math.floor((seed = Number((BigInt(seed) * 1103515245n + 12345n) % 2147483648n)) / 65536) % n; const a = new PC('a'), b = new PC('b'); await a.join(); await b.join()
    const act = async (call: (n: string, ...x: any[]) => any, tasks: any[], ents: any[]) => { const t = tasks[r(tasks.length || 1)], e = ents[r(ents.length || 1)]; switch (r(14)) {
      case 0: case 1: return call('saveTask', { title: 't' + r(99), project: 'P' + r(4), tags: ['g' + r(3)], subtasks: [{ title: 's' }] }); case 2: return t && call('saveTask', { id: t.id, title: 'r' + r(99), tags: ['g' + r(3)] }); case 3: return t && call('saveTask', { id: t.id, title: t.title, priority: r(3), subtasks: [{ title: 'n' + r(9) }] })
      case 4: return t && call('deleteTasks', [t.id]); case 5: return t && call('saveComment', t.id, 'c' + r(99)); case 6: case 7: return call('saveEntry', { title: 'e' + r(99), minutes: 5 + r(60), project: 'P' + r(4), tags: ['g' + r(3)] }); case 8: return e && call('deleteEntry', e.id)
      case 9: await call('checkIn'); return call('startTimer', { title: 'w' + r(9), project: 'P' + r(4) }); case 10: return call('stopTimer'); case 11: return t && !t.is_personal && call('startTask', t.id)
      case 12: { const h = r(9); return call('saveEntry', { title: 'span' + r(9), sessions: [{ start_at: `2026-12-1${h}T0${r(9)}:00:00.000Z`, end_at: `2026-12-1${h}T1${r(9)}:00:00.000Z` }] }) }
      default: return e && e.start_at && e.end_at && call('saveEntry', { id: e.id, title: e.title, sessions: [{ start_at: e.start_at, end_at: new Date(Date.parse(e.end_at) + 60000 * (1 + r(30))).toISOString() }] }) } }
    const pcs = [a, b]; const loc = (n: string, ...x: any[]) => (api as any)[n](...x)
    for (let i = 0; i < 90; i++) { const w = r(3); if (w === 2) await act(web, (await web('listTasks')).tasks, await web('listEntries')); else { const p = pcs[w].use(); await act(loc, tasks(), api.listEntries()); if (r(4) === 0) await p.sync() } }
    for (const p of [a, b, a, b]) expect((await p.sync()).refused).toBeUndefined(); await same(a, b); expect((getDb().prepare('SELECT (SELECT COUNT(*) FROM task)+(SELECT COUNT(*) FROM entry) c').get() as any).c).toBeGreaterThan(12)
    expect((getDb().prepare('SELECT COUNT(*) c FROM entry_span WHERE end_at IS NULL AND is_background=0').get() as any).c).toBeLessThan(2)
  }, 30_000)
})
