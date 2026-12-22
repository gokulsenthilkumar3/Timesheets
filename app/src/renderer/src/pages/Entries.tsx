import { useEffect, useState } from 'react'
import { EntryForm } from '../EntryForm'
import { EntryRow } from './Today'
import { call, useData, daysAgo, ymd, hm } from '../hooks'

export function Entries() {
  const [f, setF] = useState({ from: daysAgo(30), to: ymd(), q: '', project: '', category: '', source: '', starred: false, trash: false })
  const [rows, reload] = useData<any[]>('listEntries', f)
  const [lists] = useData<any>('lists')
  const [edit, setEdit] = useState<any>(null); const [adding, setAdding] = useState(false)
  useEffect(() => { const h = () => reload(); window.addEventListener('ts-refresh', h); return () => window.removeEventListener('ts-refresh', h) }, [reload])
  const set = (k: string, v: any) => setF(p => ({ ...p, [k]: v }))
  const total = rows?.reduce((s, e) => s + e.minutes, 0) ?? 0
  const sel = (k: string, items?: any[]) => <select value={(f as any)[k]} onChange={e => set(k, e.target.value)}><option value="">{k}</option>{items?.map(i => <option key={i.id}>{i.name}</option>)}</select>
  return (<>
    <div className="row" style={{ marginBottom: 12 }}><h2 style={{ margin: 0 }}>Entries</h2>
      <button className="btn pri right" onClick={() => { setAdding(!adding); setEdit(null) }}>{adding ? 'Close' : '+ Add (any date)'}</button></div>
    {adding && <div className="card"><EntryForm onDone={() => { setAdding(false); reload() }} allowTimer={false} /></div>}
    {edit && <div className="card"><h3 style={{ marginTop: 0 }}>Edit</h3><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></div>}
    <div className="row" style={{ marginBottom: 10 }}>
      <input type="date" value={f.from} onChange={e => set('from', e.target.value)} /><input type="date" value={f.to} onChange={e => set('to', e.target.value)} />
      <input className="grow" placeholder="Search title, details, impact…" value={f.q} onChange={e => set('q', e.target.value)} />
      {sel('project', lists?.projects)}{sel('category', lists?.categories)}{sel('source', lists?.sources)}
      <label style={{ flexDirection: 'row', gap: 5 }}><input type="checkbox" checked={f.starred} onChange={e => set('starred', e.target.checked)} />★ only</label>
      <label style={{ flexDirection: 'row', gap: 5 }}><input type="checkbox" checked={f.trash} onChange={e => set('trash', e.target.checked)} />Trash</label>
    </div>
    <div className="mute" style={{ marginBottom: 6 }}>{rows?.length ?? 0} entries · {hm(total)}</div>
    <table><thead><tr><th /><th>Entry</th><th>Time</th><th /></tr></thead><tbody>
      {rows?.map((e, i) => <>
        {(i === 0 || rows[i - 1].local_date !== e.local_date) && <tr key={'h' + e.local_date}><td colSpan={4} style={{ background: 'var(--panel)', fontWeight: 600 }}>{e.local_date}</td></tr>}
        {f.trash ? <tr key={e.id}><td /><td>{e.title}</td><td>{hm(e.minutes)}</td><td><button className="btn" onClick={() => call('restoreEntry', e.id).then(reload)}>Restore</button></td></tr>
          : <EntryRow key={e.id} e={e} onEdit={x => { setEdit(x); setAdding(false); window.scrollTo(0, 0) }} />}
      </>)}</tbody></table>
  </>)
}
