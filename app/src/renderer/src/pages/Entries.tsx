import { useEffect, useRef, useState } from 'react'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { useData, daysAgo, ymd, hm, fmtDate, openDay } from '../hooks'
import { Chips, Empty, Icon, Modal } from '../ui'

const PRESETS = [{ v: 'today', label: 'Today' }, { v: '7', label: '7 days' }, { v: '30', label: '30 days' }, { v: '90', label: 'Quarter' }, { v: 'year', label: 'This year' }, { v: 'all', label: 'All time' }]
const LIMIT = 1000
const range = (p: string) => p === 'today' ? [ymd(), ymd()] : p === 'year' ? [`${new Date().getFullYear()}-01-01`, ymd()] : p === 'all' ? ['', ''] : [daysAgo(+p), ymd()]

export function Entries() {
  const [preset, setPreset] = useState('30')
  const [f, setF] = useState({ q: '', project: '', category: '', source: '', starred: false, trash: false })
  const [from, to] = range(preset)
  const [rows, reload] = useData<any[]>('listEntries', { ...f, from, to, limit: LIMIT })
  const [lists] = useData<any>('lists')
  const [edit, setEdit] = useState<any>(null); const [adding, setAdding] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const PAGE = 150; const [shown, setShown] = useState(PAGE)
  useEffect(() => setShown(PAGE), [preset, f])
  useEffect(() => { const h = () => search.current?.focus(); window.addEventListener('ts-focus-search', h); return () => window.removeEventListener('ts-focus-search', h) }, [])
  const set = (k: string, v: any) => setF(p => ({ ...p, [k]: v }))
  const total = rows?.reduce((s, e) => s + e.minutes, 0) ?? 0
  const sel = (k: 'project' | 'category' | 'source', label: string, items?: any[]) =>
    <select aria-label={label} value={f[k]} onChange={e => set(k, e.target.value)} style={{ width: 150 }}><option value="">{label}</option>{items?.map(i => <option key={i.id}>{i.name}</option>)}</select>
  const days: Record<string, any[]> = {}; rows?.slice(0, shown).forEach(e => (days[e.local_date] ??= []).push(e))
  return (<>
    <div className="pagehead"><h1>Entries</h1><span className="sub">{rows?.length ?? 0} entries · {hm(total)}</span>
      <button className="btn pri right" onClick={() => setAdding(true)}><Icon name="plus" /> Add entry</button></div>
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}><Chips value={preset} options={PRESETS} onChange={setPreset} /></div>
      <div className="row">
        <div className="grow" style={{ position: 'relative', minWidth: 'min(220px,100%)' }}><span style={{ position: 'absolute', left: 10, top: 9, color: 'var(--mute)' }}><Icon name="search" /></span>
          <input ref={search} aria-label="Search entries" style={{ width: '100%', paddingLeft: 32 }} placeholder="Search title, details, impact…  ( / )" value={f.q} onChange={e => set('q', e.target.value)} /></div>
        {sel('project', 'All projects', lists?.projects)}{sel('category', 'All categories', lists?.categories)}{sel('source', 'All tools', lists?.sources)}
        <button className={'chip' + (f.starred ? ' on' : '')} aria-pressed={f.starred} onClick={() => set('starred', !f.starred)}><Icon name="star" size={13} fill={f.starred} /> Achievements</button>
        <button className={'chip' + (f.trash ? ' on' : '')} aria-pressed={f.trash} onClick={() => set('trash', !f.trash)}><Icon name="trash" size={13} /> Trash</button></div></div>
    {rows && rows.length >= LIMIT && <div className="banner"><Icon name="alert" /> Showing the newest {LIMIT} entries. Narrow the date range or filters to see the rest (reports and CSV export include everything).</div>}
    {!rows?.length ? <div className="card"><Empty icon="search" title={f.trash ? 'Trash is empty' : 'No entries match'} hint="Try a wider date range or clear the filters." /></div> :
      Object.entries(days).map(([date, es]) => <div className="entries" key={date} style={{ marginBottom: 12 }}>
        <div className="dayhead"><button className="link" onClick={() => openDay(date)} title="Show this day hour by hour">{fmtDate(date)}</button> <span>{hm(es.reduce((s, e) => s + e.minutes, 0))} · {es.length} {es.length === 1 ? 'entry' : 'entries'}</span></div>
        {es.map(e => <EntryRow key={e.id} e={e} trash={f.trash} onEdit={setEdit} onChanged={reload} />)}</div>)}
    {rows && rows.length > shown && <div className="row" style={{ justifyContent: 'center', margin: '8px 0 16px' }}><button className="btn" onClick={() => setShown(n => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more <span className="mute">({rows.length - shown} not shown yet)</span></button></div>}
    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></Modal>}
    {adding && <Modal title="Add entry" onClose={() => setAdding(false)}><EntryForm allowTimer={false} onDone={() => { setAdding(false); reload() }} /></Modal>}
  </>)
}
