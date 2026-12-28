import { useEffect, useMemo, useRef, useState } from 'react'
import { call, cmd, fmtDate, hm, useData } from './hooks'
import { Dot, Icon, Modal } from './ui'

export interface Command { id: string; label: string; icon: string; hint?: string; group?: string; color?: string | null; run: () => void }
const PAGE = 'Pages and actions'

/** One box for everything: tasks, logged work, projects, and every page and action. */
export function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState(''); const [sel, setSel] = useState(0); const [board] = useData<any>('listTasks'); const [lists] = useData<any>('lists'); const [found, setFound] = useState<any[]>([]); const t = q.toLowerCase().trim()
  useEffect(() => { if (t.length < 2) return setFound([]); let on = true; const w = setTimeout(() => call<any[]>('listEntries', { q: t, limit: 30 }).then(r => on && setFound(r)).catch(() => on && setFound([])), 120); return () => { on = false; clearTimeout(w) } }, [t])
  const show = (f: object) => { sessionStorage.setItem('entries', JSON.stringify(f)); cmd('goto', 'entries') }
  const list = useMemo<Command[]>(() => {
    const own = commands.filter(c => !t || c.label.toLowerCase().includes(t)).map(c => ({ ...c, group: PAGE })); if (t.length < 2) return own
    const tasks = (board?.tasks ?? []).filter((x: any) => `${x.title} ${x.external_ref ?? ''} ${x.tags.join(' ')}`.toLowerCase().includes(t)).sort((a: any, b: any) => +!!a.completed_at - +!!b.completed_at).slice(0, 6).map((x: any): Command => ({ id: 't' + x.id, group: 'Tasks', icon: x.completed_at ? 'done' : 'tasks', label: x.title, hint: x.due_date && !x.completed_at ? fmtDate(x.due_date) : undefined, run: () => { sessionStorage.setItem('open-task', String(x.id)); cmd('goto', 'tasks'); setTimeout(() => window.dispatchEvent(new Event('ts-open-task')), 60) } }))
    const seen = new Set<string>(), work = found.filter(e => !seen.has(e.title.toLowerCase()) && !!seen.add(e.title.toLowerCase())).slice(0, 5).map((e): Command => ({ id: 'e' + e.id, group: 'Logged work', icon: 'clock', label: e.title, hint: `${fmtDate(e.local_date)}, ${hm(e.minutes)}`, run: () => show({ q: e.title }) }))
    const projects = (lists?.projects ?? []).filter((p: any) => p.name.toLowerCase().includes(t)).slice(0, 4).map((p: any): Command => ({ id: 'p' + p.id, group: 'Projects', icon: 'folder', color: p.color, label: p.name, hint: 'show its entries', run: () => show({ project: p.name }) }))
    return [...tasks, ...work, ...projects, ...own.slice(0, 8)]
  }, [t, commands, board, lists, found])
  const ref = useRef<HTMLInputElement>(null); useEffect(() => { ref.current?.focus() }, []); useEffect(() => setSel(0), [t]); useEffect(() => document.getElementById(`pal-${sel}`)?.scrollIntoView({ block: 'nearest' }), [sel])
  const run = (c?: Command) => { if (c) { onClose(); c.run() } }
  return <Modal title="Search" onClose={onClose} width={600}><div className="palbox"><Icon name="search" />
    <input ref={ref} role="combobox" aria-expanded aria-controls="pal-list" aria-activedescendant={list.length ? `pal-${sel}` : undefined} value={q} placeholder="A task, work you logged, a project, a page or an action" aria-label="Search everything" onChange={e => setQ(e.target.value)}
      onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(list.length - 1, s + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) } else if (e.key === 'Enter') { e.preventDefault(); run(list[sel]) } }} /></div>
    <ul role="listbox" id="pal-list" aria-label="Results" className="pallist">{list.map((c, i) => <li key={c.id} role="presentation">{list[i - 1]?.group !== c.group && <div className="palg">{c.group}</div>}
      <div id={`pal-${i}`} role="option" aria-selected={i === sel} className={'palrow' + (i === sel ? ' sel' : '')} onMouseMove={() => sel !== i && setSel(i)} onClick={() => run(c)}>{c.color ? <span className="palc"><Dot color={c.color} /></span> : <Icon name={c.icon} />}<span className="trunc">{c.label}</span>{c.hint && (c.group === PAGE ? <kbd>{c.hint}</kbd> : <small className="mute">{c.hint}</small>)}</div></li>)}
      {!list.length && <li className="mute palnone">Nothing found for “{q.trim()}”</li>}</ul></Modal>
}
