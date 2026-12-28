import { SCHEMA_VERSION } from './db'
import { addMap, Change, collectSent, everything, gather, IdMap, partOf, pending, Remap, renumber, state, takeIn, translate } from './sync'

/** Keeps this PC's data and the account on the website the same. All work is done on the local database; this only exchanges changes. */
export interface Link { url: string; email: string; epoch: string; token?: string }
export interface SyncStatus { state: 'off' | 'connecting' | 'ok' | 'offline' | 'signin' | 'replaced' | 'error'; url?: string; email?: string; last?: string; pending: number; message?: string; refused?: number }
interface Options { load: () => Link | null; save: (l: Link | null) => void; backup: () => string; onStatus?: (s: SyncStatus) => void; onData?: () => void; pollMs?: number }
class Failure extends Error { constructor(public status: number, message: string) { super(message) } }

/** A password may only travel encrypted, or inside the own network. */
export function cleanUrl(raw: string): string {
  let u: URL; try { u = new URL(raw.includes('://') ? raw.trim() : `${/^(localhost|[\d.]+)(:|\/|$)/.test(raw.trim()) ? 'http' : 'https'}://${raw.trim()}`) } catch { throw new Error('Enter the address of the website, for example http://localhost:4820') }
  const h = u.hostname; const near = h === 'localhost' || h === '[::1]' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d+(\.\d+)*$/.test(h)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && near)) throw new Error('This address is not secure. Use one that starts with https://')
  return u.origin
}

export class SyncClient {
  private link: Link | null; private status: SyncStatus; private chain: Promise<unknown> = Promise.resolve()
  private soon?: NodeJS.Timeout; private poll?: NodeJS.Timeout; private live?: AbortController; private id = Math.random().toString(36).slice(2); private stopped = false; private queued = false
  constructor(private o: Options) { this.link = o.load(); this.status = this.link ? { state: this.link.token ? 'offline' : 'off', url: this.link.url, email: this.link.email, pending: 0 } : { state: 'off', pending: 0 } }

  info(): SyncStatus { return { ...this.status, pending: this.link?.token ? pending() : 0 } }
  private set(p: Partial<SyncStatus>) { this.status = { ...this.status, message: undefined, ...p }; this.o.onStatus?.(this.info()) }

  private async post(link: { url: string; token?: string }, path: string, data: unknown): Promise<{ body: any; token?: string }> {
    let r: Response
    try { r = await fetch(link.url + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json', 'x-client': this.id, 'user-agent': 'Timesheets for Windows', ...(link.token && { cookie: `ts_session=${link.token}` }) }, body: JSON.stringify(data) }) } catch { throw new Failure(0, 'The website can not be reached') }
    const body: any = await r.json().catch(() => null)
    if (!r.ok || !body) throw new Failure(r.ok ? 502 : r.status, body?.error ?? 'This address does not answer like Timesheets')
    return { body, token: /ts_session=([\w-]+)/.exec(r.headers.getSetCookie().join(';'))?.[1] }
  }

  start() { if (this.link?.token) { this.now(); this.listen(); clearInterval(this.poll); this.poll = setInterval(() => this.now(), this.o.pollMs ?? 60_000) } }
  stop() { this.stopped = true; this.pause() }
  private pause() { clearTimeout(this.soon); clearInterval(this.poll); this.live?.abort() }
  /** Something was changed on this PC: send it shortly, together with whatever follows right away. */
  touched() { if (!this.link?.token) return; clearTimeout(this.soon); this.soon = setTimeout(() => this.now(), 1200) }
  /** Exchange now. Never two at once; a request during a running exchange gets one more round after it. */
  now(): Promise<void> {
    if (this.queued) return this.chain as Promise<void>
    this.queued = true; return (this.chain = this.chain.then(() => { this.queued = false; return this.round() })) as Promise<void>
  }

  private async round() {
    const link = this.link; if (!link?.token || this.stopped) return
    try {
      for (let more = true, n = 0; more && n < 200; n++) {
        const g = gather(); const { body: b } = await this.post(link, '/api/sync', { version: SCHEMA_VERSION, epoch: link.epoch, cursor: state('cursor'), changes: g.changes })
        if (this.link !== link || this.stopped) return       // disconnected or restored meanwhile
        const news = takeIn({ sent: g.revs, remap: b.remap, changes: b.changes, cursor: b.cursor }); more = b.more || g.more
        if (b.rejected) this.status.refused = (this.status.refused ?? 0) + b.rejected
        if (news) this.o.onData?.()
      }
      this.set({ state: 'ok', last: new Date().toISOString() })
    } catch (e) { if (this.link === link) this.failed(e) }
  }
  private failed(e: any) {
    if (!(e instanceof Failure)) { console.error('sync', e); return this.set({ state: 'error', message: 'Syncing stopped because of a problem on this PC. Your data here is safe.' }) }
    if (e.status === 401) { this.pause(); this.link = { ...this.link!, token: undefined }; this.o.save(this.link); return this.set({ state: 'signin', message: 'Please sign in again' }) }
    if (e.status === 409) { this.pause(); return this.set({ state: 'replaced', message: e.message }) }
    this.set({ state: e.status === 0 || e.status >= 500 || e.status === 429 ? 'offline' : 'error', message: e.message })
  }

  /** Sign in. The first time the data of this PC and of the account are joined; later it simply goes on. */
  connect(rawUrl: string, email: string, password: string): Promise<SyncStatus> {
    const url = cleanUrl(rawUrl); this.pause(); const before = this.link
    const work = this.chain.then(async () => {
      this.set({ state: 'connecting', url, email })
      try {
        const token = (await this.post({ url }, '/api/login', { email, password })).token; if (!token) throw new Failure(502, 'This address does not answer like Timesheets')
        const at = { url, token }; const { body: known } = await this.post(at, '/api/sync/hello', { version: SCHEMA_VERSION, cursor: state('cursor') })
        if (!(before && before.epoch === known.epoch && state('epoch') === known.epoch && known.valid)) await this.join(at)
        this.link = { url, email, token, epoch: state('epoch') }; this.o.save(this.link); this.status.refused = undefined
      } catch (e: any) { this.link = before; this.set(before?.token ? { state: 'offline', url: before.url, email: before.email } : { state: 'off' }); this.start(); throw new Error(e instanceof Failure ? e.message : (console.error('connect', e), 'Connecting failed. Your data on this PC is unchanged or was only renumbered; nothing is lost.')) }
    })
    this.chain = work.catch(() => {})
    return work.then(async () => { this.o.onData?.(); this.start(); await this.now(); return this.info() })
  }
  private async join(at: { url: string; token: string }) {
    const { body: j } = await this.post(at, '/api/sync/join', { version: SCHEMA_VERSION })
    this.o.backup(); renumber(j.device); this.o.onData?.()
    const map: IdMap = new Map(), skipped = new Set<string>()
    const send = async (changes: Change[], first: boolean) => {
      const { body: b } = await this.post(at, '/api/sync', { version: SCHEMA_VERSION, epoch: j.epoch, cursor: -1, first, mine: j.empty, changes: changes.map(c => translate(c, map)).filter(c => !partOf(c, skipped)) })
      if (b.rejected) throw new Error(`${b.rejected} rows were refused`)
      for (const r of b.remap as Remap[]) addMap(map, r); for (const s of b.skipped as string[]) skipped.add(s)
    }
    const own = [...everything()]; for (const part of own) await send(part, true)
    const got = new Map<string, Change>(); let cursor = 0
    for (;;) {       // read the joined account; work logged here meanwhile is sent first
      for (let more = true; more;) { const { body: b } = await this.post(at, '/api/sync', { version: SCHEMA_VERSION, epoch: j.epoch, cursor, changes: [] }); for (const c of b.changes as Change[]) got.set(`${c.t}:${c.k}`, c); cursor = b.cursor; more = b.more }
      const g = gather(); if (!g.changes.length) break
      await send(g.changes, false); collectSent(g.revs)
    }
    takeIn({ changes: [...got.values()], cursor, replace: { device: j.device, epoch: j.epoch } })
  }

  /** Stop syncing. Everything stays on this PC and on the website. `forget` = the data here was replaced, so it can not simply go on later. */
  async disconnect(forget = false): Promise<SyncStatus> {
    const l = this.link; this.pause(); this.link = l && !forget ? { ...l, token: undefined } : null; this.o.save(this.link)
    this.status = { state: 'off', pending: 0, url: l?.url, email: l?.email }; this.set({})
    if (l?.token) await this.post(l, '/api/logout', {}).catch(() => {})
    return this.info()
  }

  /** The website tells us when something changed there. */
  private async listen() {
    this.live?.abort(); const ctl = (this.live = new AbortController()), link = this.link!
    for (let wait = 2000; !ctl.signal.aborted;) {
      try {
        const r = await fetch(`${link.url}/api/events?app=1&client=${this.id}`, { signal: ctl.signal, redirect: 'error', headers: { cookie: `ts_session=${link.token}` } })
        if (r.ok && r.body) { this.now(); wait = 2000; const dec = new TextDecoder(); for await (const x of r.body as any) if (dec.decode(x, { stream: true }).includes('event:')) this.now() }
      } catch { /* offline: try again */ }
      if (!ctl.signal.aborted) await new Promise<void>(ok => { const t = setTimeout(ok, wait); ctl.signal.addEventListener('abort', () => { clearTimeout(t); ok() }, { once: true }) }); wait = Math.min(wait * 2, 60_000)
    }
  }
}
