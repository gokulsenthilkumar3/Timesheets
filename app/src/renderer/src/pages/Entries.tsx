import { useEffect, useRef, useState } from 'react'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { useData, daysAgo, ymd, hm, fmtDate, openDay } from '../hooks'
import { Empty, Icon, Modal, Pop } from '../ui'

const PRESETS = [{ v: 'today', label: 'Today' }, { v: '7', label: 'Last 7 days' }, { v: '30', label: 'Last 30 days' }, { v: '90', label: 'Last 90 days' }, { v: 'year', label: 'This year' }, { v: 'all', label: 'All time' }]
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
    <select aria-label={label} value={f[k]} onChange={e => set(k, e.target.value)}><option value="">{label}</option>{items?.map(i => <option key={i.id}>{i.name}</option>)}</select>
  const days: Record<string, any[]> = {}; rows?.slice(0, shown).forEach(e => (days[e.local_date] ??= []).push(e))
  return (<>
    <div className="pagehead"><h1>All entries</h1><span className="sub">{rows?.length ?? 0} entries · {hm(total)}</span>
      <button className="btn pri right" onClick={() => setAdding(true)}><Icon name="plus" /> Add entry</button></div>
    <div className="tbar">
      <div className="esearch"><Icon name="search" /><input ref={search} aria-label="Search entries" placeholder="Search titles, notes, outcomes" value={f.q} onChange={e => set('q', e.target.value)} /></div>
      <div className="tools"><select aria-label="Period" value={preset} onChange={e => setPreset(e.target.value)}>{PRESETS.map(p => <option key={p.v} value={p.v}>{p.label}</option>)}</select>
        <Pop label="Filter" icon="filter" count={+!!f.project + +!!f.category + +!!f.source}>{sel('project', 'All projects', lists?.projects)}{sel('category', 'All categories', lists?.categories)}{sel('source', 'All tools', lists?.sources)}</Pop>
        <button className={'btn quiet' + (f.starred ? ' on' : '')} aria-label="Achievements" aria-pressed={f.starred} onClick={() => set('starred', !f.starred)}><Icon name="star" size={14} fill={f.starred} /> <span className="tl">Achievements</span></button>
        <button className={'btn quiet' + (f.trash ? ' on' : '')} aria-label="Trash" aria-pressed={f.trash} onClick={() => set('trash', !f.trash)}><Icon name="trash" size={14} /> <span className="tl">Trash</span></button></div></div>
    {rows && rows.length >= LIMIT && <div className="banner"><Icon name="alert" /> Showing the newest {LIMIT} entries. Narrow the date range or filters to see the rest (reports and CSV export include everything).</div>}
    {!rows?.length ? <div><Empty icon="search" title={f.trash ? 'Trash is empty' : 'No entries match'} hint="Try a wider date range or clear the filters." /></div> :
      Object.entries(days).map(([date, es]) => <section className="block" key={date}>
        <div className="dayhead"><button className="link" onClick={() => openDay(date)} title="Show this day hour by hour">{fmtDate(date)}</button> <span>{hm(es.reduce((s, e) => s + e.minutes, 0))} · {es.length} {es.length === 1 ? 'entry' : 'entries'}</span></div>
        <div className="entries">{es.map(e => <EntryRow key={e.id} e={e} trash={f.trash} onEdit={setEdit} onChanged={reload} />)}</div></section>)}
    {rows && rows.length > shown && <div className="row" style={{ justifyContent: 'center', margin: '8px 0 16px' }}><button className="btn" onClick={() => setShown(n => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more <span className="mute">({rows.length - shown} not shown yet)</span></button></div>}
    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></Modal>}
    {adding && <Modal title="Add entry" onClose={() => setAdding(false)}><EntryForm allowTimer={false} onDone={() => { setAdding(false); reload() }} /></Modal>}
  </>)
}
