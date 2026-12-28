import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { atLocal, fmtClockSec, parseClock } from '../../core/time'
import { EntryForm } from './EntryForm'
import { call, clockS, fmtDate, hms, openDay, secOfDayLocal, useData, ymd } from './hooks'
import { Combo, DateInput, Field } from './pickers'
import { errText } from './TaskForm'
import { Icon, Modal, TimeInput, useToast } from './ui'

const NEW = 15, FINE = 5, DRAG = 'application/x-timesheets-task'
const min = (iso: string) => secOfDayLocal(iso) / 60, snap = (m: number, s: number) => Math.round(m / s) * s
const text = (m: number) => fmtClockSec(Math.min(86399, Math.round(m * 60))), hhmm = (m: number) => (m >= 1440 ? '24:00' : text(m).slice(0, 5))
const isoAt = (date: string, m: number) => (m >= 1440 ? new Date(+atLocal(date, 0)).setHours(24, 0, 0, 0) : +atLocal(date, Math.round(m * 60)))
const iso = (date: string, m: number) => new Date(isoAt(date, m)).toISOString()

/** Give a task row this on drag start, and it can be dropped on the calendar. */
export const dragTask = (e: React.DragEvent, t: any) => { e.dataTransfer.setData(DRAG, JSON.stringify({ id: t.id, len: t.estimate_min ? Math.max(15, Math.min(240, t.estimate_min - t.spent_sec / 60)) : 60, title: t.title })); e.dataTransfer.effectAllowed = 'copyMove'; dragged = { len: t.estimate_min ? Math.max(15, Math.min(240, snap(t.estimate_min - t.spent_sec / 60, NEW))) : 60, title: t.title } }
let dragged: { len: number; title: string } | null = null      // the browser hides the dragged data until the drop, so remember its length here

interface Block { key: string; kind: 'work' | 'plan' | 'break' | 'gap' | 'background'; i: any; a: number; b: number; col: number; of: number }
interface Hold { mode: 'new' | 'move' | 'start' | 'end'; block?: Block; date: string; a: number; b: number; from: { x: number; y: number; m: number; date: string }; on: boolean; touch: boolean; saving?: boolean }

const pack = (l: Block[]) => { let group: Block[] = [], until = -1; const close = () => { const n = Math.max(0, ...group.map(g => g.col + 1)); group.forEach(g => (g.of = n)); group = [] }
  for (const w of l.sort((x, y) => x.a - y.a || y.b - x.b)) { if (w.a >= until) { close(); until = -1 } const used = new Set(group.filter(g => g.b > w.a).map(g => g.col)); w.col = 0; while (used.has(w.col)) w.col++; group.push(w); until = Math.max(until, w.b) } close() }

/**
 * One to seven days as a calendar. Solid = done, dashed = planned. Drag over free time to log it (or, ahead of now, to plan it); drag a block to move it, its edges to stretch it.
 * With the keyboard: Alt + arrows moves the block that has the focus, Alt + Shift + up / down stretches it. Everything can also be done in the dialogs that a click opens.
 */
export function TimeGrid({ from, days = 1, follow, onChanged }: { from: string; days?: number; follow?: boolean; onChanged?: () => void }) {
  const [cal, reload] = useData<any>('listCalendar', from, days); const toast = useToast(); const box = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null)
  const [hold, setHold0] = useState<Hold | null>(null); const holding = useRef<Hold | null>(null); const setHold = (h: Hold | null) => { holding.current = h; setHold0(h) }
  const [edit, setEdit] = useState<any>(null), [add, setAdd] = useState<{ date: string; start: string; end: string } | null>(null), [plan, setPlan] = useState<any>(null), [brk, setBrk] = useState<any>(null), [ghost, setGhost] = useState<{ date: string; a: number; b: number } | null>(null)
  const press = useRef(0), clicked = useRef(false); const HOUR = days > 1 ? 48 : 54; const now = new Date(), today = ymd(now), nowMin = now.getHours() * 60 + now.getMinutes()
  const live = cal?.days.some((d: any) => d.isToday); useEffect(() => { if (!live) return; const i = setInterval(() => !holding.current && reload(), 30_000); return () => clearInterval(i) }, [live, reload])
  useEffect(() => { if (holding.current?.saving) setHold(null) }, [cal])      // the saved position has arrived
  const { cols, lo, hi } = useMemo(() => {
    let lo = cal?.start ?? 540, hi = cal?.end ?? 1080
    const cols = (cal?.days ?? []).map((d: any) => {
      const end = (i: any) => { if (!i.end) return d.isToday ? nowMin : 1440; return ymd(new Date(i.end)) > d.date ? 1440 : min(i.end) }
      const l: Block[] = d.items.filter((i: any) => !['checkin', 'checkout'].includes(i.kind)).map((i: any) => { const a = min(i.start); return { key: i.kind + (i.span_id ?? i.break_id ?? i.start), kind: i.kind, i, a, b: Math.max(end(i), a + 1), col: 0, of: 1 } })
      const p: Block[] = d.plan.map((i: any) => ({ key: 'plan' + i.id, kind: 'plan', i, a: i.start_min, b: i.end_min, col: 0, of: 1 })); pack(l.filter(b => b.kind === 'work')); pack(p)
      for (const b of [...l.filter(b => b.kind !== 'gap'), ...p]) { lo = Math.min(lo, b.a); hi = Math.max(hi, b.b) } for (const i of d.items) if (i.kind === 'checkin' && ymd(new Date(i.start)) === d.date) lo = Math.min(lo, min(i.start)); if (d.isToday) hi = Math.max(hi, nowMin + 30)
      return { ...d, blocks: [...l, ...p], lanes: d.plan.length > 0 && (d.date === today || (days === 1 && d.date < today)) }
    })
    return { cols, lo: Math.max(0, Math.floor(lo / 60) * 60), hi: Math.min(1440, Math.ceil(hi / 60) * 60) }
  }, [cal, live && Math.floor(nowMin)])
  useEffect(() => { if (box.current && cal && (follow || days > 1)) box.current.scrollTop = ((live ? nowMin : lo + 180) - lo) / 60 * HOUR - box.current.clientHeight * 0.55 }, [follow, from, !cal])
  useEffect(() => { const el = grid.current; if (!el) return; const stop = (e: TouchEvent) => { if (holding.current?.on) e.preventDefault() }; el.addEventListener('touchmove', stop, { passive: false }); return () => el.removeEventListener('touchmove', stop) }, [!cal])      // once a block is picked up with a finger, the page must not scroll
  if (!cal) return <div className={'dtl' + (days > 1 ? ' multi' : '')} ref={box} aria-busy="true" />

  const y = (m: number) => ((m - lo) / 60) * HOUR
  const where = (e: { clientX: number; clientY: number }) => { const g = grid.current!.getBoundingClientRect(), w = g.width - 48; return { m: Math.max(lo, Math.min(hi, lo + ((e.clientY - g.top) / HOUR) * 60)), date: cols[Math.max(0, Math.min(days - 1, Math.floor(((e.clientX - g.left - 48) / w) * days)))].date as string } }
  const bad = (e: unknown) => { setHold(null); toast(errText(e), { kind: 'bad' }) }; const done = () => { reload(); onChanged?.() }
  const commit = async (b: Block, date: string, was: string, s: number, e: number) => {
    if (s === b.a && e === b.b && date === was) return setHold(null)
    try {
      if (b.kind === 'plan') { const old = { id: b.i.id, local_date: was, start_min: b.a, end_min: b.b }; await call('savePlan', { id: b.i.id, local_date: date, start_min: s, end_min: e }); toast(`Planned for ${days > 1 || date !== was ? fmtDate(date) + ', ' : ''}${hhmm(s)}–${hhmm(e)}`, { kind: 'ok', undo: () => call('savePlan', old).then(done).catch(bad) }) }
      else if (b.kind === 'break') { const old = { id: b.i.break_id, date: was, label: b.i.label, start_at: b.i.start, end_at: b.i.end }; await call('saveBreak', { ...old, start_at: s === b.a ? b.i.start : iso(was, s), end_at: b.i.end && (e === b.b ? b.i.end : iso(was, e)) }); toast('Break moved', { kind: 'ok', undo: () => call('saveBreak', old).then(done).catch(bad) }) }
      else { const same = date === was; const id = await call('moveSession', b.i.span_id, same && s === b.a ? b.i.start : iso(date, s), b.i.end && (same && e === b.b ? b.i.end : iso(date, e))); toast(`${b.i.title}: ${days > 1 || !same ? fmtDate(date) + ', ' : ''}${hhmm(s)}–${b.i.end ? hhmm(e) : 'now'}`, { kind: 'ok', undo: id ? () => call('moveSession', id, b.i.start, b.i.end).then(done).catch(bad) : undefined }) }
      done()
    } catch (x) { bad(x) }
  }
  const down = (e: React.PointerEvent, block?: Block) => {
    if (e.button || holding.current?.saving) return; clicked.current = false; const at = where(e), side = (e.target as HTMLElement).dataset.side as 'start' | 'end' | undefined, touch = e.pointerType !== 'mouse'
    if (block) e.stopPropagation(); const m = Math.floor(at.m / NEW) * NEW
    const h: Hold = block ? { mode: side ?? 'move', block, date: at.date, a: block.a, b: block.b, from: { x: e.clientX, y: e.clientY, ...at }, on: false, touch } : { mode: 'new', date: at.date, a: m, b: m + NEW, from: { x: e.clientX, y: e.clientY, m, date: at.date }, on: false, touch }
    holding.current = h; const id = e.pointerId; const grab = () => { try { grid.current!.setPointerCapture(id) } catch { /* the finger is already gone */ } }
    if (touch) { if (block) press.current = window.setTimeout(() => { if (holding.current === h) { grab(); setHold({ ...h, on: true }); navigator.vibrate?.(15) } }, 380) } else if (!block) grab()
  }
  const move = (e: React.PointerEvent) => {
    const h = holding.current; if (!h || h.saving) return; const far = Math.hypot(e.clientX - h.from.x, e.clientY - h.from.y)
    if (!h.on) { if (h.touch) { if (far > 8) { clearTimeout(press.current); holding.current = null } return } if (far < 4) return; if (h.block) grid.current!.setPointerCapture(e.pointerId) }
    const r = box.current!.getBoundingClientRect(); if (e.clientY > r.bottom - 30) box.current!.scrollTop += 9; else if (e.clientY < r.top + 30) box.current!.scrollTop -= 9
    const at = where(e), d = at.m - h.from.m
    if (h.mode === 'new') return setHold({ ...h, on: true, ...(at.m >= h.from.m ? { a: h.from.m, b: Math.max(h.from.m + NEW, Math.ceil(at.m / NEW) * NEW) } : { a: Math.floor(at.m / NEW) * NEW, b: h.from.m + NEW }) })
    const k = h.block!, len = k.b - k.a
    if (h.mode === 'start') setHold({ ...h, on: true, a: Math.max(0, Math.min(k.b - FINE, snap(k.a + d, FINE))) }); else if (h.mode === 'end') setHold({ ...h, on: true, b: Math.min(1440, Math.max(k.a + FINE, snap(k.b + d, FINE))) })
    else { const run = k.kind !== 'plan' && !k.i.end, a = Math.max(0, Math.min(1440 - (run ? 0 : len), Math.abs(d) < FINE / 2 ? k.a : snap(k.a + d, FINE))); setHold({ ...h, on: true, date: k.kind === 'break' || run ? h.from.date : at.date, a: run ? Math.min(a, nowMin - 1) : a, b: run ? k.b : a + len }) }
  }
  const up = (e: React.PointerEvent) => {
    clearTimeout(press.current); const h = holding.current; if (!h || h.saving) return
    if (h.mode === 'new') { setHold(null); const b = h.on ? h.b : Math.min(1440, h.a + 30); return create(h.date, h.a, b) }
    if (!h.on) { holding.current = null; return }      // a plain click: the button's own click opens it
    clicked.current = true; setTimeout(() => (clicked.current = false), 50); setHold({ ...h, on: false, saving: true }); void commit(h.block!, h.date, h.from.date, h.a, h.b); e.preventDefault()
  }
  const create = (date: string, a: number, b: number) => (date > today || (date === today && a >= nowMin - 5) ? setPlan({ local_date: date, start_min: a, end_min: b }) : setAdd({ date, start: text(a), end: text(b) }))
  const open = async (b: Block, date: string) => { if (clicked.current) return
    if (b.kind === 'gap') setAdd({ date, start: clockS(b.i.start), end: clockS(b.i.end) }); else if (b.kind === 'plan') setPlan(b.i); else if (b.kind === 'break') setBrk({ date, b: { id: b.i.break_id, label: b.i.label, start_at: b.i.start, end_at: b.i.end } })
    else { const e = (await call('day', date)).entries.find((x: any) => x.id === b.i.entry_id); if (e) setEdit(e) } }
  const keys = (e: React.KeyboardEvent, b: Block, date: string) => { if (!e.altKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || holding.current) return; const side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; const d = side ? 0 : e.key === 'ArrowUp' ? -NEW : NEW
    e.preventDefault(); if (side && (days === 1 || b.kind === 'break' || e.shiftKey)) return; const to = side ? cols[cols.findIndex((c: any) => c.date === date) + side]?.date : date; if (!to) return
    const a = e.shiftKey ? b.a : b.a + d, z = b.b + (b.kind !== 'plan' && !b.i.end ? 0 : d); if (a < 0 || z > 1440 || z - a < FINE) return; setHold({ mode: 'move', block: b, date: to, a, b: z, from: { x: 0, y: 0, m: 0, date }, on: false, touch: false, saving: true }); void commit(b, to, date, a, z) }
  const drop = (e: React.DragEvent) => { const raw = e.dataTransfer.getData(DRAG); setGhost(null); dragged = null; if (!raw) return; e.preventDefault(); const t = JSON.parse(raw), at = where(e), a = Math.floor(at.m / NEW) * NEW, b = Math.min(1440, a + Math.max(15, snap(t.len, NEW)))
    if (at.date < today) return toast('A plan is for today or later', { kind: 'bad' }); call('savePlan', { task_id: t.id, local_date: at.date, start_min: a, end_min: b }).then(() => { toast(`Planned: ${t.title}, ${hhmm(a)}–${hhmm(b)}`, { kind: 'ok' }); done() }).catch(bad) }

  const draw = (c: any, b0: Block) => {
    const mine = hold && (hold.on || hold.saving) && hold.block?.key === b0.key, b = mine ? { ...b0, a: hold.a, b: hold.b } : b0; if (mine && hold.date !== c.date) return null
    return shape(c, b, !!mine)
  }
  const shape = (c: any, b: Block, held: boolean) => {
    const { i } = b, h = Math.max(y(b.b) - y(b.a) - 2, 5), when = `${hhmm(b.a)}–${b.kind !== 'plan' && !i.end ? 'now' : hhmm(b.b)}`, split = c.lanes ? 40 : 0, plan = b.kind === 'plan', x0 = plan ? 0 : split, w = plan ? split || 100 : 100 - split
    const pos: CSSProperties = { top: y(b.a) + 1, height: h, left: `calc(${x0}% + ${(w * b.col) / b.of}% + 2px)`, width: `calc(${w / b.of}% - 4px)`, ['--c' as any]: i.color || 'var(--ctl)' }; const tiny = h < 17 ? ' tiny' : h < 38 ? ' one' : ''
    if (plan && days > 1 && c.date < today) return null
    if (b.kind === 'gap') return i.seconds < 600 || (days > 1 && i.seconds < 1800) ? null : <button key={b.key} className="dgapb" style={pos} title={`Not logged, ${when}. Click to fill in`} aria-label={`Not logged, ${when}. Fill in`} onPointerDown={e => down(e)} onClick={() => open(b, c.date)}>{h > 17 && <><Icon name="plus" size={12} /> {hms(i.seconds / 60)}{days === 1 && ' not logged'}</>}</button>
    if (b.kind === 'background') return <button key={b.key} className="dbg" style={{ top: pos.top, height: h, ['--c' as any]: i.color || 'var(--mute)' }} title={`${i.title} (background), ${when}`} aria-label={`${i.title}, background, ${when}`} onPointerDown={e => e.stopPropagation()} onClick={() => open(b, c.date)} />
    const name = b.kind === 'break' ? i.label || 'Break' : i.title, fin = plan && i.completed_at
    return <button key={b.key} className={(b.kind === 'break' ? 'dbreak' : plan ? 'dplan' : 'dblock') + (i.running ? ' live' : '') + (fin ? ' fin' : '') + tiny + (held ? ' held' : '')} style={pos} title={`${plan ? 'Planned: ' : ''}${name}, ${when}\nDrag to move, drag an edge to stretch`} aria-label={`${plan ? 'Planned: ' : ''}${name}, ${when}`} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" onPointerDown={e => down(e, b)} onClick={() => open(b, c.date)} onKeyDown={e => keys(e, b, c.date)} onContextMenu={e => holding.current && e.preventDefault()}>
      <b>{fin && <Icon name="check" size={12} />}{b.kind === 'break' && <Icon name="coffee" size={12} />} {name}</b>{b.kind !== 'break' && <span>{when}{i.project && days === 1 && ` · ${i.project}`}</span>}{h > 13 && <i className="edge top" data-side="start" />}{h > 13 && i.end !== null && <i className="edge" data-side="end" />}{held && <em>{when}</em>}</button>
  }
  return <><div className={'dtl' + (days > 1 ? ' multi' : '')} ref={box}>
    {days > 1 && <div className="dhead"><span />{cols.map((c: any) => <button key={c.date} className={c.isToday ? 'now' : ''} onClick={() => openDay(c.date)} title={`${fmtDate(c.date)}: open this day`}><b>{new Date(c.date + 'T12:00').toLocaleDateString([], { weekday: 'short' })} {+c.date.slice(8)}</b>
      <small className={c.load.full ? 'full' : ''}>{c.load.full ? <><Icon name="alert" size={12} /> {hms(c.load.overMin)} too much</> : c.workedMin >= 1 ? hms(c.workedMin) : c.load.needMin && c.date >= today ? `${hms(c.load.needMin)} planned` : '\u00a0'}</small></button>)}</div>}
    <div className="dgrid" ref={grid} style={{ height: y(hi) }} onPointerDown={e => (e.target as HTMLElement).closest('button') ? undefined : down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { clearTimeout(press.current); setHold(null) }}
      onDragOver={e => { if (!e.dataTransfer.types.includes(DRAG)) return; e.preventDefault(); const at = where(e), a = Math.floor(at.m / NEW) * NEW, b = Math.min(1440, a + (dragged?.len ?? 60)); if (ghost?.a !== a || ghost.date !== at.date) setGhost({ date: at.date, a, b }) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setGhost(null) }} onDrop={drop}>
      {Array.from({ length: (hi - lo) / 60 }, (_, k) => <div key={k} className="dhour" style={{ top: k * HOUR, height: HOUR }}><span>{hhmm(lo + k * 60)}</span></div>)}
      <div className="dcols">{cols.map((c: any) => <div key={c.date} className={'dcol' + (c.isToday ? ' now' : '')} data-date={c.date}>{c.lanes && days === 1 && <span className="dlane" aria-hidden="true">Plan</span>}{c.blocks.map((b: Block) => draw(c, b))}
        {hold?.block && hold.date === c.date && hold.from.date !== c.date && shape(c, { ...hold.block, a: hold.a, b: hold.b, col: 0, of: 1 }, true)}
        {hold?.mode === 'new' && hold.on && hold.date === c.date && <div className="ddrag" style={{ top: y(hold.a), height: y(hold.b) - y(hold.a) }}>{hhmm(hold.a)}–{hhmm(hold.b)}</div>}{ghost?.date === c.date && <div className="ddrag" style={{ top: y(ghost!.a), height: y(ghost!.b) - y(ghost!.a) }}>{hhmm(ghost!.a)}–{hhmm(ghost!.b)} {dragged?.title}</div>}
        {c.isToday && nowMin >= lo && nowMin <= hi && <div className="dnow" style={{ top: y(nowMin) }} />}</div>)}</div></div></div>
    {days === 1 && <p className="dfoot">{hhmm(lo)}–{hhmm(hi)}: your calendar hours, longer when the day is. <button className="link" onClick={() => window.dispatchEvent(new CustomEvent('ts-cmd', { detail: { name: 'goto', detail: 'settings' } }))}>Change</button></p>}
    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); done() }} /></Modal>}
    {add && <Modal title={`Log time, ${fmtDate(add.date)}`} onClose={() => setAdd(null)}><EntryForm initial={{ local_date: add.date, presetSession: add }} allowTimer={false} onDone={() => { setAdd(null); done() }} /></Modal>}
    {plan && <PlanModal p={plan} onClose={() => setPlan(null)} onSaved={done} />}{brk && <BreakModal date={brk.date} brk={brk.b} onClose={() => setBrk(null)} onSaved={done} />}</>
}

/** Plan something, or see what to do with a planned block. */
export function PlanModal({ p, onClose, onSaved }: { p: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast(); const [lists] = useData<any>('lists'); const [board] = useData<any>('listTasks'); const [f, setF] = useState({ title: p.title ?? '', project: p.project ?? '', date: p.local_date, a: text(p.start_min).slice(0, 5), b: p.end_min >= 1440 ? '23:59' : text(p.end_min).slice(0, 5) }); const [err, setErr] = useState('')
  const set = (x: Partial<typeof f>) => setF(o => ({ ...o, ...x })); const tasks = (board?.tasks ?? []).filter((t: any) => !t.completed_at && !t.is_personal && !t.assignee); const match = p.task_id ? null : tasks.find((t: any) => t.title.toLowerCase() === f.title.trim().toLowerCase())
  const over = p.id && +atLocal(p.local_date, p.end_min * 60) <= Date.now(); const act = (fn: string, msg: string) => call(fn, p.id).then(() => { toast(msg, { kind: 'ok' }); onSaved(); onClose() }).catch(e => setErr(errText(e)))
  const save = async () => { const a = parseClock(f.a), b = parseClock(f.b); if (a === null || b === null) return setErr('Times look like 14:00.'); const end = f.b === '23:59' ? 1440 : Math.round(b / 60)
    try { await call('savePlan', { id: p.id, local_date: f.date, start_min: Math.round(a / 60), end_min: end, ...(p.task_id ? {} : { title: f.title, project: match ? match.project : f.project || null, ...(match && { task_id: match.id }) }) }); toast('Plan saved', { kind: 'ok' }); onSaved(); onClose() } catch (e) { setErr(errText(e)) } }
  return <Modal title={p.id ? 'Planned time' : `Plan, ${fmtDate(p.local_date)}`} onClose={onClose} width={500}><form onSubmit={e => { e.preventDefault(); setTimeout(save) }}>
    <div className="grid">{p.task_id ? <p className="full ptitle"><Icon name="tasks" /> <b>{p.title}</b>{p.project && <span className="mute"> {p.project}</span>}</p> : <><Field label="What do you plan to do?" className="full"><Combo label="What do you plan to do?" value={f.title} onChange={title => set({ title })} options={tasks.map((t: any) => ({ name: t.title, color: t.project_color }))} placeholder="Pick a task, or type anything" plain /></Field>
        {match ? <p className="full mute small">Uses your task{match.project ? ` in ${match.project}` : ''}. Its timer starts from the plan.</p> : <Field label="Project" className="full"><Combo dot label="Project" value={f.project} onChange={project => set({ project })} options={lists?.projects ?? []} placeholder="No project" /></Field>}</>}
      <Field label="Day" className="full"><DateInput future label="Day" value={f.date} onChange={date => set({ date })} /></Field>
      <label>From<TimeInput seconds={false} value={f.a} onChange={a => set({ a })} aria-label="Planned start" /></label><label>To<TimeInput seconds={false} value={f.b} onChange={b => set({ b })} aria-label="Planned end" /></label></div>
    {err && <div role="alert" className="ferr">{err}</div>}
    <div className="row foot"><button className="btn pri">{p.id ? 'Save' : 'Add to plan'}</button>
      {p.id && !p.completed_at && (over ? <button type="button" className="btn" onClick={() => act('logPlan', 'Logged as planned')}><Icon name="check" /> I did this</button> : p.local_date === ymd() && <button type="button" className="btn" onClick={() => act('startPlan', `Timer started: ${p.title}`)}><Icon name="play" size={13} fill /> Start now</button>)}
      {p.id && <button type="button" className="btn bad right" onClick={() => call('deletePlan', p.id).then(() => { toast('Removed from the plan', { undo: () => call('savePlan', { ...p, id: undefined }).then(onSaved) }); onSaved(); onClose() })}><Icon name="trash" /> Remove</button>}</div>
    <p className="mute small">A plan never counts as worked time.</p></form></Modal>
}

const LABELS = ['Lunch', 'Break', 'Tea / coffee', 'Walk', 'Personal']
export function BreakModal({ date, brk, preset, onClose, onSaved }: { date: string; brk?: any; preset?: { start: string; end: string }; onClose: () => void; onSaved: () => void }) {
  const toast = useToast(); const [label, setLabel] = useState(brk?.label ?? 'Lunch'); const [st, setSt] = useState(brk ? clockS(brk.start_at) : preset?.start ?? ''); const [en, setEn] = useState(brk?.end_at ? clockS(brk.end_at) : preset?.end ?? ''); const [err, setErr] = useState('')
  const save = async () => {
    const a = parseClock(st), b = en ? parseClock(en) : null; if (a == null) return setErr('Start must be a 24-hour time, e.g. 14:00 or 14:00:30.'); if (en && b == null) return setErr('End must be a 24-hour time (or leave it empty if the break is still going).'); if (b != null && b <= a) return setErr('A break must end after it starts.')
    try { await call('saveBreak', { id: brk?.id, date, label, start_at: atLocal(date, a).toISOString(), end_at: b != null ? atLocal(date, b).toISOString() : null }); toast('Break saved', { kind: 'ok' }); onSaved(); onClose() } catch (e) { setErr(errText(e)) }
  }
  return <Modal title={brk ? 'Edit break' : 'Add break'} onClose={onClose} width={460}><form onSubmit={e => { e.preventDefault(); setTimeout(save) }}>
    <div className="grid"><Field label="What was it" className="full"><Combo label="What was it" value={label} onChange={setLabel} options={LABELS.map(name => ({ name }))} plain /></Field>
      <label>From<TimeInput value={st} onChange={setSt} aria-label="Break start" /></label><label>To<TimeInput value={en} onChange={setEn} aria-label="Break end" placeholder="still on" /></label></div>
    {err && <div role="alert" className="ferr">{err}</div>}
    <div className="row foot"><button className="btn pri">Save break</button>{brk && <button type="button" className="btn bad right" onClick={() => call('deleteBreak', brk.id).then(() => { toast('Break removed'); onSaved(); onClose() })}><Icon name="trash" /> Remove</button>}</div><p className="mute small">Breaks are taken off your present time.</p></form></Modal>
}
