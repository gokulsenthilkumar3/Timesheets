import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtDur } from '../../core/time'
import { call, useData, reportError, WEB } from './hooks'
import { Dot, Icon, useToast } from './ui'

const toggle = (id: number) => call('togglePin', id).catch(reportError)

/** Today page: one click stops the running timer and carries on with another task. */
export function QuickSwitch() {
  const [tasks] = useData<any[]>('quickTasks', 7); const toast = useToast()
  const list = tasks?.filter(t => !t.running) ?? []; if (!list.length) return null
  const go = (t: any) => call('continueEntry', t.id).then(() => toast(`Now on: ${t.title}`, { kind: 'ok' })).catch(reportError)
  return <div className="card qs" role="group" aria-label="Quick switch">
    <span className="mute small">Switch to</span>
    {list.map(t => <span className="qst" key={t.id}>
      <button className="qsb" onClick={() => go(t)} title={`${t.title}${t.project ? ` · ${t.project}` : ''}${t.todaySec ? ` · ${fmtDur(t.todaySec)} today` : ''}`}><Dot color={t.color} size={8} /><span className="qsn">{t.title}</span>{t.project && <span className="mute small">{t.project}</span>}</button>
      <button className={'iconbtn' + (t.pinned ? ' on' : '')} aria-pressed={t.pinned} aria-label={`Pin ${t.title}`} title={t.pinned ? 'Unpin' : 'Pin (keep it first)'} onClick={() => toggle(t.id)}><Icon name="pin" size={13} fill={t.pinned} /></button></span>)}
    <button className="link" onClick={() => window.ts.openSwitch()} title={WEB ? 'All tasks' : 'All tasks (Ctrl+Alt+S)'}>All…</button></div>
}

/** The small window behind the global shortcut: type to find a task, Enter to switch; unknown text starts a new task. */
export function Switcher({ embedded = false }: { embedded?: boolean }) {
  const [tasks] = useData<any[]>('quickTasks', 200)
  const [q, setQ] = useState(''); const [sel, setSel] = useState(0); const [err, setErr] = useState(''); const ref = useRef<HTMLInputElement>(null)
  const close = () => { setQ(''); setErr(''); window.ts.closeSwitch() }
  useEffect(() => { ref.current?.focus(); return window.ts.onFocus(() => { setQ(''); setSel(0); setErr(''); ref.current?.focus() }) }, [])
  useEffect(() => setSel(0), [q])
  const list = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return (tasks ?? []).filter(t => { const s = `${t.title} ${t.project ?? ''}`.toLowerCase(); return w.every(x => s.includes(x)) }).slice(0, 50) }, [tasks, q])
  const fresh = !!q.trim() && !list.some(t => t.title.toLowerCase() === q.trim().toLowerCase()); const n = list.length + (fresh ? 1 : 0)
  const run = (k: number) => {
    const p = k < list.length ? call('continueEntry', list[k].id) : fresh && k === list.length ? call('startTimer', { title: q.trim() }) : null
    p?.then(close).catch((e: any) => setErr(String(e.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') close()
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(n - 1, s + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) }
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) run(sel)
    else if (e.ctrlKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); if (+e.key <= list.length) run(+e.key - 1) }
  }
  const row = (k: number) => ({ role: 'option', id: 'sw-' + k, 'aria-selected': k === sel, className: k === sel ? 'sel' : '', onMouseEnter: () => setSel(k), onClick: () => run(k), ref: (el: HTMLLIElement | null) => { if (k === sel) el?.scrollIntoView({ block: 'nearest' }) } } as const)
  return <div className={embedded ? 'pal' : 'quick pal'} style={{ width: 'auto' }} onKeyDown={key}>{!embedded && <h2>Switch task <span className="mute small" style={{ fontWeight: 400 }}>Enter = switch · Ctrl+1–9 = pick · Esc = close</span></h2>}
    <input ref={ref} value={q} onChange={e => setQ(e.target.value)} placeholder="Find a task, or type a new one…" role="combobox" aria-expanded="true" aria-controls="sw-list" aria-activedescendant={n ? 'sw-' + sel : undefined} aria-label="Task" />
    {err && <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
    <ul id="sw-list" role="listbox" aria-label="Tasks" style={{ maxHeight: embedded ? '55vh' : 'calc(100vh - 120px)' }}>
      {list.map((t, k) => <li key={t.id} {...row(k)}><Dot color={t.color} size={9} /><span className="qsn grow">{t.title}</span>{t.running && <span className="pill">running</span>}{t.pinned && <Icon name="pin" size={13} fill />}
        <span className="mute small">{[t.project, t.todaySec > 0 && fmtDur(t.todaySec) + ' today'].filter(Boolean).join(' · ')}</span>{k < 9 && <kbd>{k + 1}</kbd>}</li>)}
      {fresh && <li {...row(list.length)}><Icon name="plus" /><span className="qsn grow">Start new: <b>{q.trim()}</b></span></li>}
      {!n && <li className="mute">No tasks yet. Type one and press Enter.</li>}</ul></div>
}
