import { useEffect, useState } from 'react'
import { call, useData } from '../hooks'

const KINDS: Record<string, string> = { checkin: 'Check-in reminder', checkout: 'Check-out reminder', log_nudge: 'Log nudge (minutes since last activity)',
  timer_running: 'Timer still running (minutes)', weekly_review: 'Weekly review', idle: 'Idle', break_over: 'Break over', custom: 'Custom' }

export function Settings() {
  const [s, setS] = useState<Record<string, string>>({})
  const [rem, setRem] = useState<any[]>([]); const [lists, reloadLists] = useData<any>('lists'); const [auto, setAuto] = useState(false)
  const [np, setNp] = useState({ project: '', category: '', source: '' })
  useEffect(() => { call('getSettings').then(setS); call('listReminders').then(setRem); window.ts.getAutostart().then(setAuto) }, [])
  const put = (k: string, v: string) => call('setSetting', k, v).then(setS)
  const upd = (id: number, patch: any) => setRem(rem.map(r => r.id === id ? { ...r, ...patch } : r))
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const toggleDay = (r: any, n: number) => { const set = new Set(r.weekdays.split(',').filter(Boolean).map(Number)); set.has(n) ? set.delete(n) : set.add(n); upd(r.id, { weekdays: [...set].sort().join(',') }) }
  return (<><h2>Settings</h2>
    <div className="card grid">
      <label>Target hours per day<input type="number" step="0.5" value={s.target_hours_per_day ?? ''} onChange={e => put('target_hours_per_day', e.target.value)} /></label>
      <label>Workdays (ISO, 1=Mon)<input value={s.workdays ?? ''} onChange={e => put('workdays', e.target.value)} /></label>
      <label>Backup folder (blank = Documents\TimesheetsBackups)<input value={s.backup_dir ?? ''} onChange={e => put('backup_dir', e.target.value)} /></label>
      <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={auto} onChange={async e => setAuto(await window.ts.setAutostart(e.target.checked))} />Start with Windows (needed for reminders)</label></div>
    <h3>Reminders</h3>
    {rem.map(r => <div className="card row" key={r.id}>
      <label style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!r.is_enabled} onChange={e => upd(r.id, { is_enabled: e.target.checked ? 1 : 0 })} /><b>{KINDS[r.kind] ?? r.kind}</b></label>
      <input value={r.label ?? ''} onChange={e => upd(r.id, { label: e.target.value })} style={{ width: 230 }} />
      {r.time_local !== null && <input type="time" value={r.time_local} onChange={e => upd(r.id, { time_local: e.target.value })} />}
      {r.interval_min !== null && <label style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>every<input type="number" style={{ width: 70 }} value={r.interval_min} onChange={e => upd(r.id, { interval_min: +e.target.value })} />min</label>}
      <span>{days.map((d, i) => <label key={d} style={{ display: 'inline-flex', flexDirection: 'row', gap: 2, marginRight: 6 }}><input type="checkbox" checked={r.weekdays.split(',').includes(String(i + 1))} onChange={() => toggleDay(r, i + 1)} />{d}</label>)}</span>
      <button className="btn right" onClick={() => call('saveReminder', r).then(setRem)}>Save</button></div>)}
    <h3>Projects, categories, tracked-in</h3>
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))' }}>
      {(['project', 'category', 'source'] as const).map(t => <div className="card" key={t}><b style={{ textTransform: 'capitalize' }}>{t}s</b>
        <div style={{ margin: '8px 0' }}>{lists?.[t === 'category' ? 'categories' : t + 's']?.map((x: any) => <span className="pill" key={x.id}>{x.name} <a style={{ cursor: 'pointer' }} onClick={() => call('archiveLookup', t, x.id).then(reloadLists)}>×</a></span>)}</div>
        <div className="row"><input value={np[t]} onChange={e => setNp({ ...np, [t]: e.target.value })} placeholder={`new ${t}`} />
          <button className="btn" onClick={() => np[t].trim() && call('addLookup', t, np[t]).then(() => { setNp({ ...np, [t]: '' }); reloadLists() })}>Add</button></div></div>)}</div>
  </>)
}
