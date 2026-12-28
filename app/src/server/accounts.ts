import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export interface User { id: string; email: string; timezone: string }
const DAY = 864e5, SESSION_DAYS = 30
const now = () => new Date().toISOString()
const sha = (t: string) => createHash('sha256').update(t).digest('hex')

/** Bad input or a refused request, with a message that may be shown to the user. */
export class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }

let hashing = 0
async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (hashing >= 8) throw new HttpError(429, 'The server is busy. Try again in a moment.')      // each hash is deliberately slow; do not let a flood pile up
  hashing++
  try { return await new Promise((ok, no) => scrypt(password, salt, 32, { N: 16384, r: 8, p: 5 }, (e, k) => (e ? no(e) : ok(k)))) } finally { hashing-- }
}
async function hash(password: string) { const salt = randomBytes(16); return `${salt.toString('hex')}$${(await derive(password, salt)).toString('hex')}` }
async function matches(password: string, stored: string) { const [s, h] = stored.split('$'); return timingSafeEqual(await derive(password, Buffer.from(s, 'hex')), Buffer.from(h, 'hex')) }

export function validZone(z: unknown): z is string {
  if (typeof z !== 'string' || !/^[A-Za-z0-9_+\-/]{1,60}$/.test(z)) return false
  try { new Intl.DateTimeFormat('en', { timeZone: z }); return true } catch { return false }
}
function checkPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < 10) throw new HttpError(400, 'Use a password of at least 10 characters')
  if (p.length > 200) throw new HttpError(400, 'That password is too long')
  return p
}

/** Who may sign in. Work data is NOT here: every account has its own database file (see store.ts). */
export class Accounts {
  private db: DatabaseSync
  private dummy = hash('no such user')      // unknown emails take as long as wrong passwords
  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS user (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, timezone TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS session (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, device TEXT, created_at TEXT NOT NULL, seen_at TEXT NOT NULL, expires_at TEXT NOT NULL);`)
    this.db.prepare('DELETE FROM session WHERE expires_at < ?').run(now())
  }
  close() { this.db.close() }
  count(): number { return (this.db.prepare('SELECT COUNT(*) c FROM user').get() as any).c }
  get(id: string): User | undefined { return this.db.prepare('SELECT id, email, timezone FROM user WHERE id=?').get(id) as unknown as User | undefined }

  async create(email: unknown, password: unknown, timezone: unknown, allowed: () => boolean): Promise<User> {
    const e = typeof email === 'string' ? email.trim() : ''
    if (e.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new HttpError(400, 'Enter a valid email address')
    if (!validZone(timezone)) throw new HttpError(400, 'Unknown time zone')
    const pass = await hash(checkPassword(password)); const id = randomBytes(12).toString('hex')
    if (!allowed()) throw new HttpError(403, 'New accounts are closed')      // checked again after the slow hash: two people may race for the first account
    if (this.db.prepare('SELECT 1 x FROM user WHERE email=?').get(e)) throw new HttpError(409, 'There is already an account with that email')
    this.db.prepare('INSERT INTO user(id,email,pass,timezone,created_at) VALUES (?,?,?,?,?)').run(id, e, pass, timezone, now())
    return this.get(id)!
  }
  async check(email: unknown, password: unknown): Promise<User | null> {
    const u = this.db.prepare('SELECT id, pass FROM user WHERE email=?').get(String(email ?? '').trim()) as any
    const ok = await matches(String(password ?? '').slice(0, 200), u?.pass ?? (await this.dummy))
    return u && ok ? this.get(u.id)! : null
  }
  /** Change the password and sign out every other device. */
  async changePassword(id: string, current: unknown, next: unknown, keepToken: string) {
    const u = this.db.prepare('SELECT pass FROM user WHERE id=?').get(id) as any
    if (!u || !(await matches(String(current ?? '').slice(0, 200), u.pass))) throw new HttpError(400, 'Current password is wrong')
    const p = await hash(checkPassword(next))
    this.db.prepare('UPDATE user SET pass=? WHERE id=?').run(p, id); this.db.prepare('DELETE FROM session WHERE user_id=? AND token_hash<>?').run(id, sha(keepToken))
  }
  /** Forgotten password (run on the server itself): sets a random one and signs out every device. */
  async resetPassword(email: string): Promise<string> {
    const u = this.db.prepare('SELECT id FROM user WHERE email=?').get(email.trim()) as any; if (!u) throw new HttpError(404, 'No account with that email')
    const next = randomBytes(12).toString('base64url')
    this.db.prepare('UPDATE user SET pass=? WHERE id=?').run(await hash(next), u.id); this.endAll(u.id); return next
  }
  setZone(id: string, z: unknown) { if (!validZone(z)) throw new HttpError(400, 'Unknown time zone'); this.db.prepare('UPDATE user SET timezone=? WHERE id=?').run(z, id) }

  /** Only a hash of the token is stored, so a copy of this database cannot be used to sign in. */
  open(userId: string, device: string): string {
    const t = randomBytes(32).toString('base64url')
    this.db.prepare('INSERT INTO session(token_hash,user_id,device,created_at,seen_at,expires_at) VALUES (?,?,?,?,?,?)').run(sha(t), userId, device.slice(0, 200), now(), now(), new Date(Date.now() + SESSION_DAYS * DAY).toISOString())
    return t
  }
  /** The signed-in user, or null. renewed = the 30 days were restarted, so the cookie should be sent again. */
  session(token: string | undefined): { user: User; renewed: boolean } | null {
    if (!token) return null
    const s = this.db.prepare('SELECT user_id, seen_at, expires_at FROM session WHERE token_hash=?').get(sha(token)) as any
    if (!s || s.expires_at < now()) return null
    const renewed = Date.now() - Date.parse(s.seen_at) > DAY
    if (renewed) this.db.prepare('UPDATE session SET seen_at=?, expires_at=? WHERE token_hash=?').run(now(), new Date(Date.now() + SESSION_DAYS * DAY).toISOString(), sha(token))
    const user = this.get(s.user_id); return user ? { user, renewed } : null
  }
  end(token: string) { this.db.prepare('DELETE FROM session WHERE token_hash=?').run(sha(token)) }
  endAll(userId: string) { this.db.prepare('DELETE FROM session WHERE user_id=?').run(userId) }
}

/** Slows down password guessing: after 5 wrong tries, wait 30 s, doubling up to 15 minutes. */
export class Throttle {
  private m = new Map<string, { n: number; until: number; at: number }>()
  constructor(private free = 5) {}
  check(key: string) {
    const w = (this.m.get(key)?.until ?? 0) - Date.now()
    if (w > 0) throw new HttpError(429, `Too many attempts. Try again in ${w > 90_000 ? Math.ceil(w / 60_000) + ' minutes' : Math.ceil(w / 1000) + ' seconds'}.`)
  }
  fail(key: string) {
    if (this.m.size > 10_000) for (const [k, v] of this.m) if (Date.now() - v.at > 36e5) this.m.delete(k)
    const n = (this.m.get(key)?.n ?? 0) + 1
    this.m.set(key, { n, at: Date.now(), until: n >= this.free ? Date.now() + Math.min(30_000 * 2 ** (n - this.free), 900_000) : 0 })
  }
  clear(key: string) { this.m.delete(key) }
}
