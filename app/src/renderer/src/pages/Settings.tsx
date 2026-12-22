import { useEffect, useState } from 'react'
import { call, useData } from '../hooks'
import { Chips, Dot, Icon, useToast } from '../ui'
import { getThemePref, setThemePref, ThemePref } from '../theme'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const KINDS: Record<string, string> = { checkin: 'Check-in reminder', checkout: 'Check-out reminder', log_nudge: 'Nudge to log', timer_running: 'Timer still running', weekly_review: 'Weekly review', idle: 'Idle', break_over: 'Break over', custom: 'Custom' }
const dayText = (w: string) => { const s = w.split(',').filter(Boolean).join(','); return s === '1,2,3,4,5' ? 'every weekday' : s === '1,2,3,4,5,6,7' ? 'every day' : w.split(',').filter(Boolean).map(n => DAYS[+n - 1]).join(', ') || 'never' }
const describe = (r: any) => `${r.time_local ? `at ${r.time_local}` : r.interval_min ? `every ${r.interval_min} min` : ''} · ${dayText(r.weekdays)}`

function DayPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const set = new Set(value.split(',').filter(Boolean).map(Number))
  const tog = (n: number) => { set.has(n) ? set.delete(n) : set.add(n); onChange([...set].sort().join(',')) }
  return <div className="chips" role="group" aria-label="Days">{DAYS.map((d, i) => <button key={d} className={'chip' + (set.has(i + 1) ? ' on' : '')} aria-pressed={set.has(i + 1)} onClick={() => tog(i + 1)}>{d}</button>)}</div>
}

export function Settings() {
  const toast = useToast()
  const [tab, setTab] = useState('general')
  const [s, setS] = useState<Record<string, string>>({}); const [rem, setRem] = useState<any[]>([]); const [auto, setAuto] = useState(false)
  const [lists, reloadLists] = useData<any>('lists'); const [theme, setTheme] = useState<ThemePref>(getThemePref())
  const [sec, setSec] = useState({ hasPin: false, cur: '', next: '', next2: '', msg: '' })
  const [np, setNp] = useState({ project: '', category: '', source: '' })
  const refreshSec = () => window.ts.lockState().then(x => setSec(p => ({ ...p, hasPin: x.hasPin })))
  useEffect(() => { call('getSettings').then(setS); call('listReminders').then(setRem); window.ts.getAutostart().then(setAuto); refreshSec() }, [])
  const put = (k: string, v: string) => { setS(p => ({ ...p, [k]: v })); call('setSetting', k, v) }
  const upd = (id: number, patch: any) => setRem(rem.map(r => r.id === id ? { ...r, ...patch } : r))
  const saveRem = (r: any) => call('saveReminder', r).then(x => { setRem(x); toast('Reminder saved', { kind: 'ok' }) })

  return (<><div className="pagehead"><h1>Settings</h1></div>
    <div className="tabs" role="tablist">{[['general', 'General'], ['reminders', 'Reminders'], ['security', 'Security'], ['data', 'Data & backup'], ['lists', 'Projects & tags']].map(([k, l]) =>
      <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

    {tab === 'general' && <div className="card grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(260px,100%),1fr))' }}>
      <label>Theme<Chips value={theme} onChange={v => { setThemePref(v); setTheme(v) }} options={[{ v: 'system', label: 'Follow Windows' }, { v: 'light', label: 'Light' }, { v: 'dark', label: 'Dark' }]} /></label>
      <label>Target hours per day<input type="number" step="0.5" min={1} max={16} value={s.target_hours_per_day ?? ''} onChange={e => put('target_hours_per_day', e.target.value)} /></label>
      <label className="full">Workdays<DayPicker value={s.workdays ?? '1,2,3,4,5'} onChange={v => put('workdays', v)} /></label>
      <label className="inline full"><input type="checkbox" checked={auto} onChange={async e => setAuto(await window.ts.setAutostart(e.target.checked))} />Start with Windows (needed for reminders after a reboot; use the installed app, not dev mode)</label></div>}

    {tab === 'reminders' && <div className="card row"><button className="btn" onClick={async () => { const r = await window.ts.testNotification(); toast(r.ok ? 'Test notification sent. Did it appear?' : 'Notification problem: ' + r.error, { kind: r.ok ? 'ok' : 'bad' }) }}>Send test notification</button>
      <span className="mute small">Windows only shows reminders for the installed app (it needs its Start-menu shortcut). Use this to check.</span></div>}
    {tab === 'reminders' && rem.map(r => <div className="card" key={r.id}>
      <div className="row"><label className="inline"><input type="checkbox" checked={!!r.is_enabled} onChange={e => { const n = { ...r, is_enabled: e.target.checked ? 1 : 0 }; upd(r.id, n); saveRem(n) }} /><b>{KINDS[r.kind] ?? r.kind}</b></label>
        <span className="mute small">{describe(r)}</span></div>
      <div className="row" style={{ marginTop: 10 }}>
        <label style={{ width: 280 }}>Message<input value={r.label ?? ''} onChange={e => upd(r.id, { label: e.target.value })} /></label>
        {r.time_local !== null && <label>Time<input type="time" value={r.time_local} onChange={e => upd(r.id, { time_local: e.target.value })} /></label>}
        {r.interval_min !== null && <label style={{ width: 120 }}>Every (min)<input type="number" min={5} value={r.interval_min} onChange={e => upd(r.id, { interval_min: +e.target.value })} /></label>}
        <label>Days<DayPicker value={r.weekdays} onChange={v => upd(r.id, { weekdays: v })} /></label>
        <button className="btn right" onClick={() => saveRem(r)}>Save</button></div></div>)}

    {tab === 'security' && <div className="card">
      <p className="mute" style={{ marginTop: 0 }}>{sec.hasPin ? 'PIN lock is ON: the app locks at start, when Windows locks, and after being hidden in the tray.' : 'No PIN set.'} It stops other people using the app on this PC. The database file itself is not encrypted (use BitLocker for that).</p>
      <div className="row">
        {sec.hasPin && <input type="password" aria-label="Current PIN" placeholder="Current PIN" value={sec.cur} onChange={e => setSec({ ...sec, cur: e.target.value })} />}
        <input type="password" aria-label="New PIN" placeholder={sec.hasPin ? 'New PIN' : 'Choose PIN (4+ characters)'} value={sec.next} onChange={e => setSec({ ...sec, next: e.target.value })} />
        <input type="password" aria-label="Repeat PIN" placeholder="Repeat PIN" value={sec.next2} onChange={e => setSec({ ...sec, next2: e.target.value })} />
        <button className="btn pri" onClick={async () => {
          if (sec.next !== sec.next2) return setSec({ ...sec, msg: 'PINs do not match' })
          const r = await window.ts.setPin(sec.next, sec.cur || undefined)
          setSec({ hasPin: r.ok || sec.hasPin, cur: '', next: '', next2: '', msg: r.ok ? '' : r.error ?? 'Failed' }); if (r.ok) toast('PIN saved', { kind: 'ok' })
        }}>{sec.hasPin ? 'Change PIN' : 'Set PIN'}</button>
        {sec.hasPin && <button className="btn bad" onClick={async () => { const r = await window.ts.removePin(sec.cur); setSec({ hasPin: !r.ok, cur: '', next: '', next2: '', msg: r.ok ? '' : r.error ?? 'Failed' }); if (r.ok) toast('PIN removed') }}>Remove PIN</button>}
        {sec.hasPin && <button className="btn" onClick={() => window.ts.lockNow()}><Icon name="lock" /> Lock now</button>}
        {sec.msg && <span style={{ color: 'var(--bad)' }}>{sec.msg}</span>}</div>
      <label style={{ marginTop: 14, maxWidth: 360 }}>Auto-lock after hidden in tray (minutes, 0 = immediately)
        <input type="number" min={0} value={s.lock_after_min ?? '5'} onChange={e => { setS({ ...s, lock_after_min: e.target.value }); window.ts.setLockAfter(+e.target.value) }} /></label></div>}

    {tab === 'data' && <div className="card">
      <label style={{ maxWidth: 520 }}>Backup folder (blank = Documents\TimesheetsBackups; avoid synced folders)<input value={s.backup_dir ?? ''} onChange={e => put('backup_dir', e.target.value)} /></label>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn pri" onClick={async () => toast('Backup saved: ' + await window.ts.backupNow(), { kind: 'ok' })}>Back up now</button>
        <button className="btn" onClick={async () => toast(`Imported ${await window.ts.importCsv()} rows from the old log.csv`, { kind: 'ok' })}>Import old log.csv</button>
        <span className="mute small">A backup also runs automatically each day (last 14 kept).</span></div></div>}

    {tab === 'lists' && <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(280px,100%),1fr))' }}>
      {(['project', 'category', 'source'] as const).map(t => <div className="card" key={t}><b style={{ textTransform: 'capitalize' }}>{t === 'source' ? 'Tracked in' : t + 's'}</b>
        <div style={{ margin: '10px 0' }}>{lists?.[t === 'category' ? 'categories' : t + 's']?.map((x: any) => <div key={x.id} className="row" style={{ gap: 8, marginBottom: 4 }}>
          {t !== 'source' ? <input type="color" aria-label={`Colour for ${x.name}`} value={x.color || '#5aa2ff'} style={{ width: 30, padding: 1, minHeight: 28 }} onChange={e => call('setColor', t, x.id, e.target.value).then(reloadLists)} /> : <Dot />}
          <span className="grow">{x.name}</span>
          <button className="iconbtn danger" aria-label={`Archive ${x.name}`} title="Archive" onClick={() => call('archiveLookup', t, x.id).then(reloadLists)}><Icon name="x" size={14} /></button></div>)}</div>
        <div className="row"><input className="grow" value={np[t]} aria-label={`New ${t}`} onChange={e => setNp({ ...np, [t]: e.target.value })} placeholder={`New ${t}`}
          onKeyDown={e => e.key === 'Enter' && np[t].trim() && call('addLookup', t, np[t]).then(() => { setNp({ ...np, [t]: '' }); reloadLists() })} />
          <button className="btn" onClick={() => np[t].trim() && call('addLookup', t, np[t]).then(() => { setNp({ ...np, [t]: '' }); reloadLists() })}>Add</button></div></div>)}</div>}
  </>)
}
