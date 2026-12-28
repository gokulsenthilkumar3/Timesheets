import { useState } from 'react'
import { fmtDur } from '../../core/time'
import { call, clock, openDay } from './hooks'
import { Icon, Tag, useToast } from './ui'

/** The ticket, as a link when its tool has an address (Projects & tags, Tracked in). */
function Ticket({ e }: { e: any }) {
  const n = /\d+/.exec(e.external_ref)?.[0] ?? '', url = e.source_url && e.source_url.replace('{ref}', encodeURIComponent(e.external_ref)).replace('{number}', n)
  return url?.startsWith('https://') ? <a href={url} target="_blank" rel="noreferrer" onClick={x => x.stopPropagation()}>{e.external_ref} <Icon name="open" size={11} /></a> : <span>{e.external_ref}</span>
}
/**
 * One entry in a list. Semantics: a plain row; the TITLE is the only "open/edit" button (keyboard + screen reader),
 * and Star / Edit / Delete are sibling buttons. Clicking elsewhere on the row is a mouse convenience only.
 */
export function EntryRow({ e, onEdit, trash, onChanged }: { e: any; onEdit?: (e: any) => void; trash?: boolean; onChanged?: () => void }) {
  const toast = useToast(); const [more, setMore] = useState(false)   // touch screens: the rarer actions open on demand
  const running = !!e.running_since
  const bg = !!e.is_background
  const shared = !bg && e.wall_sec - e.live_sec > 1
  const spans: any[] = e.spans ?? []
  const cont = () => call('continueEntry', e.id).then(() => { toast(`Continuing: ${e.title}`, { kind: 'ok' }); onChanged?.() }).catch((x: any) => toast(String(x.message ?? x).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'bad' }))
  async function del(ev: React.MouseEvent) {
    ev.stopPropagation(); await call('deleteEntry', e.id)
    toast('Entry deleted', { undo: () => call('restoreEntry', e.id) }); onChanged?.()
  }
  const pin = (ev: React.MouseEvent) => { ev.stopPropagation(); call('togglePin', e.id).then((on: boolean) => { toast(on ? 'Pinned: offered first in the bar at the top' : 'Unpinned', { kind: 'ok' }); onChanged?.() }) }
  const star = (ev: React.MouseEvent) => { ev.stopPropagation(); call('toggleStar', e.id).then(() => onChanged?.()) }
  return (
    <div className="erow" onClick={() => !trash && onEdit?.(e)}>
      <div style={{ minWidth: 0 }}>
        {trash ? <div className="t">{e.title}</div>
          : <button className="rowtitle" onClick={ev => { ev.stopPropagation(); onEdit?.(e) }}><span className="sr">Edit </span>{e.title}</button>}
        {e.impact && <div className="imp">→ {e.impact}</div>}
        <div className="facts">{e.project && <Tag color={e.project_color}>{e.project}</Tag>}{e.category && <span>{e.category}</span>}{e.source && <span>{e.source}</span>}{e.external_ref && <Ticket e={e} />}{e.tags && e.tags.split(',').map((t: string) => <span key={t}>#{t}</span>)}
          {bg && <span title="Runs beside your work and adds no hours">background</span>}{!!e.is_achievement && <span className="star"><Icon name="star" size={11} fill /> achievement</span>}</div>
      </div>
      <div className="etime">
        {running ? <span><i className="dot" /><b>{fmtDur(bg ? e.wall_sec : e.live_sec)}</b></span> : <b className={bg ? 'mute' : ''}>{fmtDur(bg ? e.wall_sec : e.live_sec)}</b>}
        {bg && <div className="mute small">adds no hours</div>}
        {shared && <div className="mute small" title="It overlapped another task, so the time is split. Change the split in Timesheet, Day.">shared, {fmtDur(e.wall_sec)} on the clock</div>}
        {spans.length > 0 && <div className="mute small sessline">{spans.slice(0, 3).map((x, i) => <span key={x.id ?? i}>{clock(x.start_at)}–{x.end_at ? clock(x.end_at) : 'now'}</span>)}{spans.length > 3 && <span>+{spans.length - 3} more</span>}</div>}
        {e.series_days > 1 && <div className="mute small" title="This task continues on other days">↔ {e.series_days} days · {fmtDur(e.series_seconds)} total</div>}
      </div>
      <div className={'acts' + (more ? ' open' : '')} onClick={ev => ev.stopPropagation()}>
        {trash ? <button className="btn" onClick={() => call('restoreEntry', e.id).then(() => onChanged?.())}><Icon name="undo" /> Restore</button> : <>
          {!running && <button className="iconbtn play" title="Continue now" aria-label={`Continue ${e.title}`} onClick={cont}><Icon name="play" fill size={14} /></button>}
          <button className="iconbtn moreacts" aria-expanded={more} aria-label={`More for ${e.title}`} onClick={() => setMore(!more)}><Icon name="more" /></button>
          <button className="iconbtn" title="Show this day hour by hour" aria-label={`Open ${e.local_date} day log`} onClick={() => openDay(e.local_date)}><Icon name="day" /></button>
          {!bg && <button className={'iconbtn' + (e.is_pinned ? ' on' : '')} aria-label={`Pin ${e.title} `} title="Pin: offer it first in the bar at the top" onClick={pin}><Icon name="pin" fill={!!e.is_pinned} /></button>}
          <button className={'iconbtn' + (e.is_achievement ? ' on' : '')} aria-pressed={!!e.is_achievement} aria-label="Achievement" title="Mark as achievement" onClick={star}><Icon name="star" fill={!!e.is_achievement} /></button>
          <button className="iconbtn" title="Edit" aria-label={`Edit ${e.title}`} onClick={() => onEdit?.(e)}><Icon name="edit" /></button>
          <button className="iconbtn danger" title="Delete (can undo)" aria-label={`Delete ${e.title}`} onClick={del}><Icon name="trash" /></button></>}
      </div>
    </div>)
}
