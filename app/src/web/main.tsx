import { start, me, Me, login, signup, onOnline } from './bridge'      // first: it installs window.ts, which the screens read when they load
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree/wght.css'
import '../renderer/src/styles.css'
import { App } from '../renderer/src/App'
import { Icon, ToastProvider } from '../renderer/src/ui'
import { Logo } from '../renderer/src/icons'
import { initTheme } from '../renderer/src/theme'

function Login({ info }: { info: Me }) {
  const [create, setCreate] = useState(info.signup !== 'closed'); const [f, setF] = useState({ email: '', pw: '', code: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const go = async (e: React.FormEvent) => { e.preventDefault(); setErr(''); setBusy(true)
    try { await (create ? signup(f.email, f.pw, f.code) : login(f.email, f.pw)); location.reload() } catch (x: any) { setErr(x.message); setBusy(false) } }
  return <main className="login"><form className="card" onSubmit={go}>
    <Logo size={52} /><h1>{create ? 'Create your account' : 'Sign in to Timesheets'}</h1>
    <label>Email<input type="email" autoComplete="username" required autoFocus value={f.email} onChange={set('email')} /></label>
    <label>Password{create && ' (10 characters or more)'}<input type="password" autoComplete={create ? 'new-password' : 'current-password'} required minLength={create ? 10 : undefined} value={f.pw} onChange={set('pw')} /></label>
    {create && info.signup === 'code' && <label>Setup code (shown where the server was started)<input inputMode="numeric" autoComplete="one-time-code" required value={f.code} onChange={set('code')} /></label>}
    {err && <div role="alert" className="err">{err}</div>}
    <button className="btn pri" disabled={busy}>{busy ? 'One moment…' : create ? 'Create account' : 'Sign in'}</button>
    {info.signup !== 'closed' && <button type="button" className="link" onClick={() => { setCreate(!create); setErr('') }}>{create ? 'I already have an account' : 'Create an account'}</button>}
  </form></main>
}
function Offline() {
  const [ok, setOk] = useState(true)
  useEffect(() => { let t: any; const off = onOnline(v => { clearTimeout(t); if (v) setOk(true); else t = setTimeout(() => setOk(false), 4000) }); return () => { off(); clearTimeout(t) } }, [])
  return ok ? null : <div className="offline" role="status"><Icon name="alert" size={14} /> No connection. Changes cannot be saved right now.</div>
}

initTheme()
const root = createRoot(document.getElementById('root')!)
me().then(info => { if (info.user) { start(info.user); root.render(<ToastProvider><Offline /><App /></ToastProvider>) } else root.render(<Login info={info} />) })
  .catch(e => root.render(<main className="login"><div className="card"><h1>Timesheets</h1><p>{e.message}</p><button className="btn pri" onClick={() => location.reload()}>Try again</button></div></main>))
