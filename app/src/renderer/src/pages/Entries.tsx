import { useEffect, useRef, useState } from 'react'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { useData, hm, fmtDate, openDay } from '../hooks'
import { period, Range, RangeInput } from '../pickers'
import { Empty, Icon, Modal, Pop } from '../ui'

const LIMIT = 1000

export function Entries() {
  const [asked] = useState(() => { const x = JSON.parse(sessionStorage.getItem('entries') ?? 'null'); sessionStorage.removeItem('entries'); return x })
  const [when, setWhen] = useState<Range>(asked ? (asked.from ? { k: 'custom', from: asked.from, to: asked.to } : { k: 'all', from: '', to: '' }) : period('30'))
  const [f, setF] = useState<{ q: string; project: string; category: string; source: string; tag: string; starred: boolean; trash: boolean }>({ q: '', project: '', category: '', source: '', tag: '', starred: false, trash: false, ...(asked && { q: asked.q ?? '', project: asked.project ?? '', category: asked.category ?? '', source: asked.source ?? '', tag: asked.tag ?? '' }) })
  const { from, to } = when
  const [rows, reload] = useData<any[]>('listEntries', { ...f, from, to, limit: LIMIT })
  const [lists] = useData<any>('lists')
  const [edit, setEdit] = useState<any>(null); const [adding, setAdding] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const PAGE = 150; const [shown, setShown] = useState(PAGE)
  useEffect(() => setShown(PAGE), [when, f])
  useEffect(() => { const h = () => search.current?.focus(); window.addEventListener('ts-focus-search', h); return () => window.removeEventListener('ts-focus-search', h) }, [])
  const set = (k: string, v: any) => setF(p => ({ ...p, [k]: v }))
  const total = rows?.reduce((s, e) => s + e.minutes, 0) ?? 0
  const sel = (k: 'project' | 'category' | 'source' | 'tag', label: string, items?: any[]) =>
    <select aria-label={label} value={f[k]} onChange={e => set(k, e.target.value)}><option value="">{label}</option>{items?.map(i => <option key={i.id}>{i.name}</option>)}</select>
  const days: Record<string, any[]> = {}; rows?.slice(0, shown).forEach(e => (days[e.local_date] ??= []).push(e))
  return (<>
    <div className="pagehead"><h1>All entries</h1><span className="sub">{rows?.length ?? 0} entries · {hm(total)}</span>
      <button className="btn pri right" onClick={() => setAdding(true)}><Icon name="plus" /> Add entry</button></div>
    <div className="tbar">
      <div className="esearch"><Icon name="search" /><input ref={search} aria-label="Search entries" placeholder="Search titles, notes, outcomes" value={f.q} onChange={e => set('q', e.target.value)} /></div>
      <div className="tools"><RangeInput all value={when} onChange={setWhen} />
        <Pop label="Filter" icon="filter" count={+!!f.project + +!!f.category + +!!f.source + +!!f.tag}>{sel('project', 'All projects', lists?.projects)}{sel('category', 'All categories', lists?.categories)}{sel('source', 'All tools', lists?.sources)}{sel('tag', 'All tags', lists?.tags)}{(f.project || f.category || f.source || f.tag) && <button className="link" onClick={() => setF(p => ({ ...p, project: '', category: '', source: '', tag: '' }))}>Clear filters</button>}</Pop>
        <button className={'btn quiet' + (f.starred ? ' on' : '')} aria-label="Achievements" aria-pressed={f.starred} onClick={() => set('starred', !f.starred)}><Icon name="star" size={14} fill={f.starred} /> <span className="tl">Achievements</span></button>
        <button className={'btn quiet' + (f.trash ? ' on' : '')} aria-label="Trash" aria-pressed={f.trash} onClick={() => set('trash', !f.trash)}><Icon name="trash" size={14} /> <span className="tl">Trash</span></button></div></div>
    {(f.project || f.category || f.source || f.tag) && <div className="row active">{(['project', 'category', 'source', 'tag'] as const).filter(k => f[k]).map(k => <button key={k} className="chip on" title="Remove this filter" onClick={() => set(k, '')}>{f[k]} <Icon name="x" size={12} /></button>)}</div>}
    {rows && rows.length >= LIMIT && <div className="banner"><Icon name="alert" /> Showing the newest {LIMIT} entries. Narrow the date range or filters to see the rest (reports and CSV export include everything).</div>}
    {!rows?.length ? <div><Empty icon="search" title={f.trash ? 'Trash is empty' : 'No entries here'} hint={f.trash ? undefined : 'Try a wider date range, clear the filters, or add your first entry.'}>{!f.trash && <button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" /> Add an entry</button>}</Empty></div> :
      Object.entries(days).map(([date, es]) => <section className="block" key={date}>
        <div className="dayhead"><button className="link" onClick={() => openDay(date)} title="Show this day hour by hour">{fmtDate(date)}</button> <span>{hm(es.reduce((s, e) => s + e.minutes, 0))} · {es.length} {es.length === 1 ? 'entry' : 'entries'}</span></div>
        <div className="entries">{es.map(e => <EntryRow key={e.id} e={e} trash={f.trash} onEdit={setEdit} onChanged={reload} />)}</div></section>)}
    {rows && rows.length > shown && <div className="row" style={{ justifyContent: 'center', margin: '8px 0 16px' }}><button className="btn" onClick={() => setShown(n => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more <span className="mute">({rows.length - shown} not shown yet)</span></button></div>}
    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></Modal>}
    {adding && <Modal title="Add entry" onClose={() => setAdding(false)}><EntryForm allowTimer={false} onDone={() => { setAdding(false); reload() }} /></Modal>}
  </>)
}
