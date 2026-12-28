import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtClockSec } from '../../core/time'
import { clock, hms, secOfDayLocal, ymd } from './hooks'
import { Icon } from './ui'

const HOUR = 54, SNAP = 15
const min = (iso: string) => secOfDayLocal(iso) / 60
const text = (m: number) => fmtClockSec(Math.min(86399, Math.round(m * 60)))

/** A day as a calendar column. Click or drag on free space to log it; click a block to open it. The list next to it offers the same without a mouse. */
export function DayTimeline({ log, onEdit, onAdd, onBreak, follow }: { log: any; onEdit: (entryId: number) => void; onAdd: (start: string, end: string) => void; onBreak?: (item: any) => void; follow?: boolean }) {
  const box = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null); const [drag, setDrag] = useState<{ a: number; b: number } | null>(null); const from = useRef<number | null>(null)
  const today = log.date === ymd(), nowMin = min(new Date().toISOString()); const endOf = (i: any) => { if (!i.end) return today ? nowMin : 1440; const e = min(i.end); return ymd(new Date(i.end)) > log.date ? 1440 : e }
  const { blocks, lo, hi } = useMemo(() => {
    const items = log.items.filter((i: any) => i.kind !== 'checkin' && i.kind !== 'checkout').map((i: any) => ({ i, a: min(i.start), b: Math.max(endOf(i), min(i.start) + 1) }))
    const lo = Math.max(0, Math.floor(Math.min(9 * 60, ...items.map((x: any) => x.a)) / 60) * 60 ), hi = Math.min(1440, Math.ceil(Math.max(18 * 60, today ? nowMin + 30 : 0, ...items.map((x: any) => x.b)) / 60) * 60)
    // work that overlaps is put side by side
    const work = items.filter((x: any) => x.i.kind === 'work').sort((x: any, y: any) => x.a - y.a); let group: any[] = [], until = -1
    const close = () => { const n = Math.max(0, ...group.map(g => g.col + 1)); group.forEach(g => (g.of = n)); group = [] }
    for (const w of work) { if (w.a >= until) { close(); until = -1 } const used = new Set(group.filter(g => g.b > w.a).map(g => g.col)); w.col = 0; while (used.has(w.col)) w.col++; group.push(w); until = Math.max(until, w.b) } close()
    return { blocks: items as any[], lo, hi }
  }, [log, today && Math.floor(nowMin)])
  useEffect(() => { if (follow && box.current) box.current.scrollTop = ((today ? nowMin : lo + 240) - lo) / 60 * HOUR - box.current.clientHeight * 0.6 }, [follow, log.date])
  const y = (m: number) => ((m - lo) / 60) * HOUR; const at = (e: React.PointerEvent) => Math.max(lo, Math.min(hi, lo + ((e.clientY - grid.current!.getBoundingClientRect().top) / HOUR) * 60))
  const down = (e: React.PointerEvent) => { if (e.button || e.target !== grid.current) return; const m = Math.floor(at(e) / SNAP) * SNAP; from.current = m; if (e.pointerType === 'mouse') { grid.current!.setPointerCapture(e.pointerId); setDrag({ a: m, b: m + SNAP }) } }
  const move = (e: React.PointerEvent) => { if (from.current === null || e.pointerType !== 'mouse') return; const m = at(e); setDrag(m >= from.current ? { a: from.current, b: Math.max(from.current + SNAP, Math.ceil(m / SNAP) * SNAP) } : { a: Math.floor(m / SNAP) * SNAP, b: from.current + SNAP }) }
  const up = () => { const s = from.current; from.current = null; if (s === null) return; const d = drag && drag.b - drag.a > SNAP ? drag : { a: s, b: Math.min(1440, s + 30) }; setDrag(null); onAdd(text(d.a), text(d.b)) }
  return <div className="dtl" ref={box}><div className="dgrid" ref={grid} style={{ height: y(hi) }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { from.current = null; setDrag(null) }}>
    {Array.from({ length: (hi - lo) / 60 }, (_, k) => <div key={k} className="dhour" style={{ top: k * HOUR, height: HOUR }}><span>{String(lo / 60 + k).padStart(2, '0')}:00</span></div>)}
    {blocks.map(({ i, a, b, col = 0, of = 1 }, k) => { const h = Math.max(y(b) - y(a) - 2, 4), pos = { top: y(a) + 1, height: h }; const when = `${clock(i.start)} to ${i.end ? clock(i.end) : 'now'}`
      if (i.kind === 'gap') return i.seconds < 600 ? null : <button key={k} className="dgapb" style={pos} title={`Not logged, ${when}. Click to fill in`} onClick={() => onAdd(fmtClockSec(secOfDayLocal(i.start)), fmtClockSec(secOfDayLocal(i.end)))}>{h > 17 && <><Icon name="plus" size={12} /> {hms(i.seconds / 60)} not logged</>}</button>
      if (i.kind === 'break') return <button key={k} className="dbreak" style={pos} title={`${i.label || 'Break'}, ${when}`} disabled={!onBreak} onClick={() => onBreak?.(i)}>{h > 17 && <><Icon name="coffee" size={12} /> {i.label || 'Break'}</>}</button>
      if (i.kind === 'background') return <button key={k} className="dbg" style={{ ...pos, ['--c' as any]: i.color || 'var(--mute)' }} title={`${i.title} (background), ${when}`} aria-label={`${i.title}, background, ${when}`} onClick={() => onEdit(i.entry_id)} />
      return <button key={k} className={'dblock' + (i.running ? ' live' : '') + (h < 38 ? ' one' : '') + (h < 17 ? ' tiny' : '')} style={{ ...pos, ['--c' as any]: i.color || 'var(--mute)', left: `calc(52px + (100% - 66px) * ${col / of})`, width: `calc((100% - 66px) / ${of} - 2px)` }} title={`${i.title}, ${when}`} onClick={() => onEdit(i.entry_id)}><b>{i.title}</b><span>{when.replace(' to ', '–')}{i.project && ` · ${i.project}`}</span></button> })}
    {drag && <div className="ddrag" style={{ top: y(drag.a), height: y(drag.b) - y(drag.a) }}>{text(drag.a).slice(0, 5)}–{text(drag.b).slice(0, 5)}</div>}
    {today && nowMin <= hi && <div className="dnow" style={{ top: y(nowMin) }} />}</div></div>
}
