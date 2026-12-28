import { useEffect, useState } from 'react'
import { useToast } from './ui'
import type { SyncInfo } from './global'

/** Only in the desktop app: the connection to the website. */
export function useSync(): SyncInfo | null {
  const [s, setS] = useState<SyncInfo | null>(null)
  useEffect(() => { const sync = window.ts.sync; if (!sync) return; sync.status().then(setS).catch(() => {}); return sync.onStatus(setS) }, [])
  return s
}
const ago = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '')
const short: Record<SyncInfo['state'], string> = { off: 'Only on this PC', connecting: 'Connecting…', ok: 'Synced', offline: 'Offline, saved here', signin: 'Sign in again', replaced: 'Connect again', error: 'Sync problem' }

/** One line at the bottom of the menu, so trouble with syncing is noticed on every page. */
export function SyncLine({ open }: { open: () => void }) {
  const s = useSync(); const bad = s && ['signin', 'replaced', 'error'].includes(s.state)
  return <button className={'nav syncline' + (bad ? ' warn' : '')} onClick={open} title={s?.message ?? 'Website connection'}><i className={'sdot ' + (bad ? 'bad' : s?.state ?? 'off')} /><span className="lbl">{short[s?.state ?? 'off']}</span></button>
}

export function SyncSettings() {
  const s = useSync(), toast = useToast(); const [f, setF] = useState({ url: '', email: '', pw: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  useEffect(() => { if (s?.url) setF(p => ({ ...p, url: p.url || s.url!, email: p.email || s.email! })) }, [s?.url])
  if (!s) return null
  const linked = ['ok', 'offline', 'error'].includes(s.state)
  const connect = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await window.ts.sync!.connect(f.url, f.email, f.pw); setF({ ...f, pw: '' }); toast('Connected. This PC and the website now show the same.', { kind: 'ok' }) } catch (x: any) { setErr(String(x?.message ?? x).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) } finally { setBusy(false) }
  }
  return <>{linked && !busy ? <div className="card"><div className="row"><span><i className={'sdot ' + (s.state === 'error' ? 'bad' : s.state)} /> <b>{s.state === 'ok' ? 'Connected' : s.state === 'offline' ? 'The website can not be reached' : 'Sync problem'}</b><br />
      <span className="mute small">{s.email} on {s.url}{s.last && <> · last synced at {ago(s.last)}</>}{s.pending > 0 && <> · changes waiting to be sent: {s.pending}</>}</span></span>
      <span className="right row"><button className="btn" onClick={() => window.ts.sync!.now()}>Sync now</button><button className="btn bad" onClick={() => window.ts.sync!.disconnect().then(() => toast('Disconnected. Your data stays here and on the website.'))}>Disconnect</button></span></div>
      {s.state === 'offline' && <p className="small" style={{ marginBottom: 0 }}>Keep working: everything is saved on this PC and sent when the website is back.</p>}
      {s.state === 'error' && <p role="alert" className="small" style={{ color: 'var(--bad)', marginBottom: 0 }}>{s.message}</p>}
      {!!s.refused && <p className="small" style={{ marginBottom: 0 }}>The website could not take {s.refused} of the changes made here. They are still on this PC.</p>}</div>
    : <form className="card" onSubmit={connect}><b>{s.state === 'signin' ? 'Sign in again' : 'Connect to the website'}</b>
      <p className="mute small">{s.state === 'signin' || s.state === 'replaced' ? s.message : 'Your tasks and hours will be the same in this app and on the website. Without a connection you keep working here, and it catches up later.'}</p>
      <div className="grid"><label>Website address<input required value={f.url} placeholder="http://localhost:4820" onChange={e => setF({ ...f, url: e.target.value })} /></label>
        <label>Email<input type="email" required value={f.email} autoComplete="username" onChange={e => setF({ ...f, email: e.target.value })} /></label>
        <label>Password<input type="password" required value={f.pw} autoComplete="current-password" onChange={e => setF({ ...f, pw: e.target.value })} /></label></div>
      {err && <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
      <button className="btn pri" style={{ marginTop: 12 }} disabled={busy}>{busy ? 'Connecting…' : s.state === 'signin' ? 'Sign in' : 'Connect'}</button></form>}
    <div className="card mute small"><b>What is shared:</b> tasks, comments, files, entries, timers, days, reviews, reminders, projects, tags and general settings. The first time, the work on this PC and on the website is joined; nothing is thrown away, and a backup is made first.
      <br /><b>What stays on this PC:</b> PIN, shortcuts, voice settings and the backup folder. The password is not saved; the sign-in is kept encrypted by Windows.
      <br /><b>Same thing changed in both places while offline:</b> different fields are both kept; for the same field, this PC's change wins when it reconnects. Only one focus timer can run, so the one started last goes on.</div></>
}
