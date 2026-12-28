import { useEffect, useRef, useState } from 'react'
import { hm, hms } from './hooks'
import { Dot } from './ui'

export interface Part { name: string; color?: string | null; minutes: number }
export interface Column { key: string; label: string; title: string; parts: Part[] }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Width of the chart in real pixels, so text and gaps never get squeezed. */
function useWidth() { const ref = useRef<HTMLDivElement>(null); const [w, setW] = useState(0); useEffect(() => { const o = new ResizeObserver(e => setW(Math.round(e[0].contentRect.width))); o.observe(ref.current!); return () => o.disconnect() }, []); return [ref, w] as const }

/** Hours as columns, split by project, with an optional target line. Point at a column (or move to it with Tab) for the numbers. */
export function Columns({ data, target, height = 190, onPick, print }: { data: Column[]; target?: number; height?: number; onPick?: (key: string) => void; print?: boolean }) {
  const [box, w0] = useWidth(); const [at, setAt] = useState<number | null>(null); const w = print ? 700 : w0; const sum = (c: Column) => c.parts.reduce((s, p) => s + p.minutes, 0)
  const top = Math.max(60, (target ?? 0) * 1.12, ...data.map(sum)), step = [60, 120, 240, 300, 600, 1200, 2400, 6000].find(s => top / s <= 4.2) ?? 12000, max = Math.ceil(top / step) * step, left = 34, foot = 20, H = height - foot - 8, y = (m: number) => 8 + H - (m / max) * H
  const slot = (w - left) / Math.max(1, data.length), bw = Math.max(3, Math.min(30, slot * 0.66)), every = Math.ceil(38 / Math.max(1, slot)); const c = at === null ? null : data[at]
  return <div className="chart" ref={box} onPointerLeave={() => setAt(null)}>{w > 0 && <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="group" aria-label="Hours, as columns" style={print ? { width: '100%', height: 'auto' } : undefined}>
    {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => <g key={i}><line x1={left} x2={w} y1={y(i * step)} y2={y(i * step)} className="gline" /><text x={left - 6} y={y(i * step) + 4} textAnchor="end">{(i * step) / 60}h</text></g>)}
    {data.map((d, i) => { const x = left + i * slot + (slot - bw) / 2, vis = d.parts.filter(p => p.minutes > 0); let base = 0
      return <g key={d.key} role={onPick ? 'button' : 'img'} tabIndex={print ? undefined : 0} aria-label={`${d.title}: ${hm(sum(d))}. ${vis.map(p => `${p.name} ${hm(p.minutes)}`).join(', ')}`} className={'gcol' + (at !== null && at !== i ? ' dim' : '')} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} onClick={() => onPick?.(d.key)} onKeyDown={e => e.key === 'Enter' && onPick?.(d.key)} style={{ cursor: onPick ? 'pointer' : undefined }}>
        <rect x={left + i * slot} y={0} width={slot} height={height} fill="transparent" />
        {vis.map((p, k) => { const y1 = y(base), y0 = y(base += p.minutes), h = Math.max(1, y1 - y0 - (k ? 2 : 0)); return k === vis.length - 1 && h > 4 ? <path key={p.name} d={`M${x} ${y0 + h}v${-(h - 3)}q0 -3 3 -3h${bw - 6 > 0 ? bw - 6 : 0}q3 0 3 3v${h - 3}z`} fill={p.color || 'var(--bar)'} /> : <rect key={p.name} x={x} y={y0} width={bw} height={h} fill={p.color || 'var(--bar)'} /> })}
        {i % every === 0 && <text x={left + i * slot + slot / 2} y={height - 4} textAnchor="middle">{d.label}</text>}</g> })}
    {!!target && <line x1={left} x2={w} y1={y(target)} y2={y(target)} className="gtarget" />}</svg>}
    {c && !print && <div className="tip" style={{ left: Math.max(4, Math.min(w - 216, left + at! * slot + slot / 2 - 106)) }}><b>{c.title}</b><span className="tipsum">{hm(sum(c))}</span>{c.parts.filter(p => p.minutes > 0).sort((a, b) => b.minutes - a.minutes).map(p => <span key={p.name} className="tiprow"><Dot color={p.color} size={8} /><span className="trunc">{p.name}</span><b>{hm(p.minutes)}</b></span>)}</div>}</div>
}
export const Legend = ({ items }: { items: { name: string; color?: string | null }[] }) => <div className="legend">{items.map(i => <span key={i.name}><Dot color={i.color} size={9} /> {i.name}</span>)}</div>

/** When in the week the work happens: darker = more. Empty hours at the edges are left out. */
export function HeatMap({ heat }: { heat: number[][] }) {
  const used = Array.from({ length: 24 }, (_, h) => h).filter(h => heat.some(d => d[h] >= 1)); if (!used.length) return <p className="mute">No work with start and end times in this period.</p>
  const a = Math.min(used[0], 9), z = Math.max(used.at(-1)!, 17), hours = Array.from({ length: z - a + 1 }, (_, i) => a + i), max = Math.max(...heat.flat()), days = heat.map((d, i) => ({ d, i, sum: d.reduce((x, y) => x + y, 0) })).filter(x => x.i < 5 || x.sum > 0)
  return <div className="heat" role="table" aria-label="Hours by weekday and time of day" style={{ gridTemplateColumns: `36px repeat(${hours.length},minmax(0,1fr)) 62px` }}>
    {days.map(({ d, i, sum }) => <div role="row" key={i} style={{ display: 'contents' }}><span role="rowheader" className="hd">{DAYS[i]}</span>{hours.map(h => <i role="cell" key={h} title={`${DAYS[i]} ${h}:00–${h + 1}:00: ${hms(d[h])}`} aria-label={`${h}:00, ${hms(d[h])}`} style={{ ['--a' as any]: d[h] >= 1 ? Math.round(14 + (d[h] / max) * 86) + '%' : '0%' }} />)}<span role="cell" className="hs">{sum >= 1 ? hms(sum) : '–'}</span></div>)}
    <span />{hours.map(h => <span key={h} className="hh" aria-hidden="true">{(h - a) % 2 === 0 ? h : ''}</span>)}<span /></div>
}
/** A list with bars: name, hours, share. A row can lead to its entries. */
export function Share({ rows, onPick, limit = 8 }: { rows: Part[]; onPick?: (name: string) => void; limit?: number }) {
  const [all, setAll] = useState(false); const max = Math.max(1, ...rows.map(r => r.minutes)), total = rows.reduce((s, r) => s + r.minutes, 0) || 1; if (!rows.length) return <p className="mute">Nothing logged in this period.</p>
  return <div className="share2">{(all ? rows : rows.slice(0, limit)).map(r => { const inside = <><span className="srn">{r.color && <Dot color={r.color} />}<span className="trunc">{r.name}</span></span><span className="srv">{hm(r.minutes)} <span className="mute">{Math.round((r.minutes / total) * 100)}%</span></span><span className="bar"><i style={{ width: (r.minutes / max) * 100 + '%', background: r.color || undefined }} /></span></>
    return onPick ? <button key={r.name} className="srow2" title={`Show the entries of ${r.name}`} onClick={() => onPick(r.name)}>{inside}</button> : <div key={r.name} className="srow2">{inside}</div> })}{rows.length > limit && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show less' : `${rows.length - limit} more`}</button>}</div>
}
