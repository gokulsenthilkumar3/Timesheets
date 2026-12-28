import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http'
import { timingSafeEqual, createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import * as api from '../main/api'
import { collect, mergeIn, newDevice, state } from '../main/sync'
import { SCHEMA_VERSION } from '../main/db'
import { isReadCall } from '../main/channels'
import { collectDue } from '../main/due'
import { Accounts, HttpError, Throttle, User } from './accounts'
import { Store } from './store'

export interface Options {
  dataDir: string; webDir?: string
  /** anyone may create an account (otherwise only the first one can be created) */
  openSignup?: boolean
  /** needed to create the first account from another computer */
  setupCode?: string
  /** the site is served over https (by a proxy in front): cookies are https-only */
  https?: boolean
  /** a proxy sits in front: take the visitor's address from X-Forwarded-For */
  proxy?: boolean
  /** the header in which the proxy reports the visitor's address (it must overwrite what visitors send) */
  ipHeader?: string
}
/** Only these may send more than 2 MB. */
const LARGE = new Set(['addTaskFile', 'importTasks'])
const INTERNAL = new Set(['isRealDate', 'purgeTrash', 'hasWork', 'targetMinutes', 'peopleNames'])
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' }
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

function body(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((ok, no) => {
    const parts: Buffer[] = []; let n = 0
    req.on('data', (c: Buffer) => { n += c.length; if (n > max) { no(new HttpError(413, 'That is too large')); req.pause() } else parts.push(c) })
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no)
  })
}
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

export function createApp(o: Options): { server: Server; close: () => Promise<void> } {
  mkdirSync(o.dataDir, { recursive: true })
  const accounts = new Accounts(join(o.dataDir, 'accounts.db')), store = new Store(o.dataDir)
  const perUser = new Throttle(5), perIp = new Throttle(20)
  // the built site is read once into memory: a request can only ever name one of these files
  const files = new Map<string, Buffer>()
  if (o.webDir) for (const f of readdirSync(o.webDir, { recursive: true, withFileTypes: true })) if (f.isFile()) { const p = join(f.parentPath, f.name); files.set('/' + relative(o.webDir, p).replace(/\\/g, '/'), readFileSync(p)) }

  // ---- live updates: one open connection per tab ----
  interface Tab { res: ServerResponse; user: string; client: string; token: string; app: boolean }
  const tabs = new Set<Tab>()
  const send = (t: Tab, event: string, data: unknown = {}) => t.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  const changed = (user: string, except?: string) => { for (const t of tabs) if (t.user === user && t.client !== except) send(t, 'changed') }
  const drop = (user: string, which: (t: Tab) => boolean) => { for (const t of [...tabs]) if (t.user === user && which(t)) { send(t, 'signedout'); t.res.end(); tabs.delete(t) } }
  const timers = [
    setInterval(() => {   // reminders go to accounts that have the site open
      for (const id of new Set([...tabs].filter(t => !t.app).map(t => t.user))      /* a PC reminds by itself */) try {
        const u = accounts.get(id); if (!u) continue
        const due = store.run(u, () => collectDue(), true)
        if (due.length) for (const t of tabs) if (t.user === id && !t.app) send(t, 'reminder', due.map(r => ({ id: r.id, kind: r.kind, label: r.label })))
      } catch (e) { console.error('reminders', e) }
    }, 30_000),
    setInterval(() => { for (const t of [...tabs]) if (accounts.session(t.token)) t.res.write(': ping\n\n'); else { t.res.end(); tabs.delete(t) } }, 25_000),
    setInterval(() => store.backupAll(), 3600_000)
  ]
  timers.forEach(t => t.unref())

  const cookie = (t: string, age: number) => `ts_session=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${o.https ? '; Secure' : ''}`
  const ipOf = (req: IncomingMessage) => (o.ipHeader && String(req.headers[o.ipHeader.toLowerCase()] ?? '')) || (o.proxy && String(req.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim()) || req.socket.remoteAddress || '?'
  /** Someone sitting at the computer that runs the server. */
  const isLocal = (req: IncomingMessage) => !o.proxy && !req.headers['x-forwarded-for'] && /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress ?? '')
  const signup = (req: IncomingMessage) => o.openSignup ? 'open' : accounts.count() > 0 ? 'closed' : isLocal(req) ? 'open' : o.setupCode ? 'code' : 'closed'

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x'), path = url.pathname
    const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(v ?? null)) }
    if (!path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed')
      const name = path === '/' ? '/index.html' : path, f = files.get(name); if (!f) throw new HttpError(404, 'Not found')
      res.writeHead(200, { 'content-type': MIME[extname(name)] ?? 'application/octet-stream', 'cache-control': name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : f); return
    }

    const token = /(?:^|;\s*)ts_session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]
    const s = accounts.session(token); if (s?.renewed) res.setHeader('set-cookie', cookie(token!, 30 * 86400))
    if (req.method === 'POST') {   // only our own pages may post (SameSite=Strict already keeps the cookie away from other sites)
      const from = req.headers.origin; if (from && new URL(from).host !== req.headers.host) throw new HttpError(403, 'Wrong origin')
      if (!/^application\/(json|octet-stream)\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Wrong content type')
    }
    let size = 0      // of the last request read by input()
    const input = async (max = 2_000_000) => { try { const raw = await body(req, max); size = raw.length; const v = JSON.parse(raw.toString('utf8')); if (v && typeof v === 'object') return v } catch (e) { if (e instanceof HttpError) throw e } throw new HttpError(400, 'Bad request') }
    const enter = (u: User) => json({ user: { email: u.email, timezone: u.timezone } }, 200, { 'set-cookie': cookie(accounts.open(u.id, String(req.headers['user-agent'] ?? '')), 30 * 86400) })
    const route = `${req.method} ${path}`

    if (route === 'GET /api/me') return json({ user: s ? { email: s.user.email, timezone: s.user.timezone } : null, signup: signup(req) })
    if (route === 'POST /api/signup') {
      const b = await input(), ip = ipOf(req), mode = signup(req); perIp.check(ip)
      if (mode === 'closed') throw new HttpError(403, 'New accounts are closed')
      if (mode === 'code' && !same(String(b.code ?? ''), o.setupCode!)) { perIp.fail(ip); throw new HttpError(403, 'Wrong setup code') }
      if (o.openSignup) perIp.fail(ip)      // limits how many accounts one address can create
      return enter(await accounts.create(b.email, b.password, b.timezone, () => signup(req) !== 'closed'))
    }
    if (route === 'POST /api/login') {
      const b = await input(), ip = ipOf(req), key = `${String(b.email ?? '').trim().toLowerCase().slice(0, 200)}|${ip}`
      perIp.check(ip); perUser.check(key)
      const u = await accounts.check(b.email, b.password)
      if (!u) { perIp.fail(ip); perUser.fail(key); throw new HttpError(401, 'Wrong email or password') }
      perUser.clear(key); return enter(u)
    }
    if (!s || !token) throw new HttpError(401, 'Please sign in')
    const u = s.user, client = String(req.headers['x-client'] ?? '')

    if (route === 'POST /api/call') {
      const { name, args = [] } = await input(8_000_000)
      if (typeof name !== 'string' || !Array.isArray(args) || INTERNAL.has(name) || !Object.hasOwn(api, name) || typeof (api as any)[name] !== 'function') throw new HttpError(404, 'Unknown request')
      if (size > 2_000_000 && !LARGE.has(name)) throw new HttpError(413, 'Too large')
      const write = !isReadCall(name); let r: unknown
      try { r = store.run(u, () => (api as any)[name](...args), write) } catch (e: any) { throw new HttpError(400, String(e?.message ?? e)) }
      json({ result: r ?? null }); if (write) changed(u.id, client); return
    }
    if (path.startsWith('/api/sync') && req.method === 'POST') {      // the desktop app (main/syncClient.ts)
      const b = await input(16_000_000)
      if (b.version !== SCHEMA_VERSION) throw new HttpError(426, Number(b.version) < SCHEMA_VERSION ? 'This app is older than the website. Please install the new version.' : 'The website is older than this app. Please update the website.')
      if (path === '/api/sync/hello') return json(store.run(u, () => ({ epoch: state('epoch'), valid: Number(b.cursor) <= state('rev') })))
      if (path === '/api/sync/join') return json(store.run(u, () => ({ ...newDevice(), empty: !api.hasWork() }), true))
      if (path !== '/api/sync' || !Array.isArray(b.changes) || !Number.isSafeInteger(b.cursor)) throw new HttpError(400, 'Bad request')
      const r = store.run(u, () => {
        if (b.epoch !== state('epoch') || b.cursor > state('rev')) throw new HttpError(409, 'The data on the website was replaced by a backup. Connect again to join it with this PC.')
        const m = b.changes.length ? mergeIn(b.changes, b.first === true, b.mine === true) : { remap: [], skipped: [], rejected: 0 }
        const files = new Set<string>(b.changes.filter((c: any) => c.t === 'task_file' && c.row).map((c: any) => `${c.t}:${c.k}`))      // no need to send a file back
        return { ...m, ...(b.cursor < 0 ? { changes: [], cursor: -1, more: false } : collect(b.cursor, undefined, files)) }
      }, b.changes.length > 0)
      json(r); if (b.changes.length) changed(u.id, client); return
    }
    if (route === 'GET /api/events') {
      if ([...tabs].filter(t => t.user === u.id).length >= 30) throw new HttpError(429, 'Too many open tabs')
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); res.write('retry: 3000\n\n')
      const t: Tab = { res, user: u.id, client: url.searchParams.get('client') ?? '', token, app: url.searchParams.has('app') }; tabs.add(t); req.on('close', () => tabs.delete(t)); return
    }
    if (route === 'GET /api/export') {
      const f = store.export(u); res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="timesheets-${new Date().toISOString().slice(0, 10)}.db"` }); res.end(f); return
    }
    if (route === 'POST /api/import') { const n = store.import(u, await body(req, 60_000_000)); json({ entries: n }); changed(u.id, client); return }
    if (route === 'POST /api/timezone') { accounts.setZone(u.id, (await input()).timezone); json({ ok: true }); changed(u.id); return }
    if (route === 'POST /api/password') {
      const b = await input(), key = `pw|${u.id}`; perUser.check(key)
      try { await accounts.changePassword(u.id, b.current, b.next, token) } catch (e: any) { if (/wrong/.test(e.message)) perUser.fail(key); throw e }
      perUser.clear(key); drop(u.id, t => t.token !== token); return json({ ok: true })
    }
    if (route === 'POST /api/logout') { accounts.end(token); drop(u.id, t => t.token === token && t.client !== client); return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) }) }
    if (route === 'POST /api/logout-all') { accounts.endAll(u.id); drop(u.id, t => t.client !== client); return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) }) }
    throw new HttpError(404, 'Not found')
  }

  const server = createServer((req, res) => {
    res.setHeader('content-security-policy', CSP); res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('x-frame-options', 'DENY')
    if (o.https) res.setHeader('strict-transport-security', 'max-age=31536000')
    handle(req, res).catch(e => {
      const status = e instanceof HttpError ? e.status : 500; if (status === 500) console.error(req.method, req.url, e)
      if (res.headersSent) return res.end()
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(status === 413 ? { connection: 'close' } : {}) }); res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong on the server' : e.message }))
    })
  })
  server.requestTimeout = 60_000
  const close = () => new Promise<void>(ok => { timers.forEach(clearInterval); for (const t of tabs) t.res.end(); server.close(() => { store.shutdown(); accounts.close(); ok() }); server.closeAllConnections() })
  return { server, close }
}
