import { useState } from 'react'
import { Icon, useToast } from './ui'

/** Settings that exist only on the website. window.ts.web is always set where these are shown. */
const web = () => window.ts.web!
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const msg = (e: any) => String(e?.message ?? e)

/** Minutes ahead of UTC, now and in half a year: two names for the same zone (Asia/Calcutta, Asia/Kolkata) are not a difference. */
const offsets = (z: string) => [0, 182].map(d => { const t = new Date(Date.now() + d * 864e5); t.setSeconds(0, 0)
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map(x => [x.type, +x.value]))
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - +t) / 60000 }).join()

/** A virtual machine is often set to UTC: times typed there would be saved wrongly, so say it loudly. */
export function ZoneWarning() {
  const acc = web().timezone, dev = here(); const [ok, setOk] = useState(false)
  if (ok || !dev || offsets(acc) === offsets(dev)) return null
  return <div className="banner" role="alert"><Icon name="alert" /><span style={{ flex: '1 1 260px' }}><b>This device's clock is set to {dev}, your account to {acc}.</b> Times you type or read here will be off. Change the time zone in this device's settings, or, if you have moved, switch your account.</span>
    <button className="btn" onClick={() => web().setTimezone(dev).then(() => location.reload())}>Use {dev}</button><button className="btn ghost" onClick={() => setOk(true)}>Hide</button></div>
}

export function WebNotify() {
  const has = 'Notification' in window; const [p, setP] = useState(has ? Notification.permission : 'denied')
  return <div className="card row">{has && p === 'default' && <button className="btn" onClick={() => Notification.requestPermission().then(setP)}>Allow notifications</button>}
    <span className="mute small">{p === 'granted' ? 'Notifications are on for this browser.' : p === 'default' ? 'Without permission, reminders appear only inside the page.' : 'This browser shows reminders only inside the page.'} Reminders on the website work while it is open in a tab; the desktop app also reminds you from the tray.</span></div>
}

export function WebData() {
  const toast = useToast(); const [sure, setSure] = useState(false); const [busy, setBusy] = useState(false)
  const bring = async () => { setBusy(true); try { const n = await web().importBackup(); if (n !== null) { toast(`Brought in ${n} entries`, { kind: 'ok' }); setSure(false) } } catch (e) { toast(msg(e), { kind: 'bad' }) } finally { setBusy(false) } }
  return <><div className="card"><b>Take your data with you</b>
    <p className="mute small">A complete copy of your entries, days and settings. The desktop app opens it with Settings → Data & backup → Restore a backup.</p>
    <button className="btn pri" onClick={() => web().exportBackup()}>Download a copy</button></div>
    <div className="card"><b>Bring in data from the desktop app</b>
      <p className="mute small">In the desktop app press “Back up now”, then choose that file here. It <b>replaces</b> everything in this account (the old data is kept on the server as a safety copy).</p>
      {sure ? <div className="row"><button className="btn bad" disabled={busy} onClick={bring}>{busy ? 'Working…' : 'Replace my data: choose file'}</button><button className="btn ghost" onClick={() => setSure(false)}>Cancel</button></div>
        : <div className="row"><button className="btn" onClick={() => setSure(true)}>Bring in a backup…</button>
          <button className="btn" onClick={() => window.ts.importCsv().then(n => toast(`Imported ${n} rows from the old log.csv`, { kind: 'ok' })).catch(e => toast(msg(e), { kind: 'bad' }))}>Import old log.csv</button></div>}</div></>
}

export function WebAccount() {
  const toast = useToast(); const [f, setF] = useState({ cur: '', next: '', next2: '' }); const [err, setErr] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); if (f.next !== f.next2) return setErr('The new passwords do not match')
    try { await web().changePassword(f.cur, f.next); setF({ cur: '', next: '', next2: '' }); toast('Password changed. Other devices were signed out.', { kind: 'ok' }) } catch (x) { setErr(msg(x)) }
  }
  const field = (k: keyof typeof f, label: string, ac: string) => <label>{label}<input type="password" autoComplete={ac} required value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
  return <><div className="card row"><span>Signed in as <b>{web().email}</b><br /><span className="mute small">Time zone: {web().timezone}</span></span>
    <span className="right row"><button className="btn" onClick={() => web().signOut(false)}>Sign out</button><button className="btn bad" onClick={() => web().signOut(true)}>Sign out on all devices</button></span></div>
    <form className="card" onSubmit={save}><b>Change password</b>
      <div className="grid" style={{ marginTop: 10 }}>{field('cur', 'Current password', 'current-password')}{field('next', 'New password (10 characters or more)', 'new-password')}{field('next2', 'New password again', 'new-password')}</div>
      {err && <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
      <button className="btn pri" style={{ marginTop: 12 }}>Change password</button></form></>
}
