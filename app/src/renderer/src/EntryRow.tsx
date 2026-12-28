import { fmtDur } from '../../core/time'
import { call, clockS, openDay } from './hooks'
import { Dot, Icon, useToast } from './ui'

/**
 * One entry in a list. Semantics: a plain row; the TITLE is the only "open/edit" button (keyboard + screen reader),
 * and Star / Edit / Delete are sibling buttons. Clicking elsewhere on the row is a mouse convenience only.
 */
export function EntryRow({ e, onEdit, trash, onChanged }: { e: any; onEdit?: (e: any) => void; trash?: boolean; onChanged?: () => void }) {
  const toast = useToast()
  const running = !!e.running_since
  const bg = !!e.is_background
  const shared = !bg && e.wall_sec - e.live_sec > 1
  const spans: any[] = e.spans ?? []
  const cont = () => call('continueEntry', e.id).then(() => { toast(`Continuing: ${e.title}`, { kind: 'ok' }); onChanged?.() }).catch((x: any) => toast(String(x.message ?? x).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'bad' }))
  async function del(ev: React.MouseEvent) {
    ev.stopPropagation(); await call('deleteEntry', e.id)
    toast('Entry deleted', { undo: () => call('restoreEntry', e.id) }); onChanged?.()
  }
  const pin = (ev: React.MouseEvent) => { ev.stopPropagation(); call('togglePin', e.id).then((on: boolean) => { toast(on ? 'Pinned to quick switch' : 'Unpinned', { kind: 'ok' }); onChanged?.() }) }
  const star = (ev: React.MouseEvent) => { ev.stopPropagation(); call('toggleStar', e.id).then(() => onChanged?.()) }
  return (
    <div className="erow" onClick={() => !trash && onEdit?.(e)}>
      <span style={{ paddingTop: 5 }}><Dot color={e.project_color} size={10} /></span>
      <div style={{ minWidth: 0 }}>
        {trash ? <div className="t">{e.title}</div>
          : <button className="rowtitle" onClick={ev => { ev.stopPropagation(); onEdit?.(e) }}><span className="sr">Edit </span>{e.title}</button>}
        {e.impact && <div className="imp">→ {e.impact}</div>}
        <div>{e.task_id && <span className="pill" title="This time belongs to a task"><Icon name="check" size={12} /> task</span>}{bg && <span className="pill"><Icon name="layers" size={12} /> background</span>}{[e.project, e.category, e.source, e.external_ref].filter(Boolean).map((x: string, i: number) => <span className="pill" key={i}>{x}</span>)}
          {e.tags && e.tags.split(',').map((t: string) => <span className="pill" key={t}>#{t}</span>)}</div>
      </div>
      <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        {running ? <span><i className="dot" />running · <b>{fmtDur(bg ? e.wall_sec : e.live_sec)}</b></span> : <b className={bg ? 'mute' : ''}>{fmtDur(bg ? e.wall_sec : e.live_sec)}</b>}
        {bg && <div className="mute small">adds no hours</div>}
        {shared && <div className="mute small" title="It overlapped another task, so the time is split. Change the split in the Day log.">shared, {fmtDur(e.wall_sec)} on the clock</div>}
        {spans.length > 0 && <div className="mute small sessline">{spans.slice(0, 3).map((x, i) => <span key={x.id ?? i}>{clockS(x.start_at)}–{x.end_at ? clockS(x.end_at) : 'now'}</span>)}{spans.length > 3 && <span>+{spans.length - 3} more</span>}</div>}
        {e.series_days > 1 && <div className="mute small" title="This task continues on other days">↔ {e.series_days} days · {fmtDur(e.series_seconds)} total</div>}
      </div>
      <div className="acts" onClick={ev => ev.stopPropagation()}>
        {trash ? <button className="btn" onClick={() => call('restoreEntry', e.id).then(() => onChanged?.())}><Icon name="undo" /> Restore</button> : <>
          {!running && <button className="iconbtn" title="Continue this task now (new session)" aria-label={`Continue ${e.title}`} onClick={cont}><Icon name="play" /></button>}
          <button className="iconbtn" title="Show this day hour by hour" aria-label={`Open ${e.local_date} day log`} onClick={() => openDay(e.local_date)}><Icon name="calendar" /></button>
          {!bg && <button className={'iconbtn' + (e.is_pinned ? ' on' : '')} aria-label={`Pin ${e.title} to quick switch`} title="Pin / unpin in quick switch" onClick={pin}><Icon name="pin" fill={!!e.is_pinned} /></button>}
          <button className={'iconbtn' + (e.is_achievement ? ' on' : '')} aria-pressed={!!e.is_achievement} aria-label="Achievement" title="Mark as achievement" onClick={star}><Icon name="star" fill={!!e.is_achievement} /></button>
          <button className="iconbtn" title="Edit" aria-label={`Edit ${e.title}`} onClick={() => onEdit?.(e)}><Icon name="edit" /></button>
          <button className="iconbtn danger" title="Delete (can undo)" aria-label={`Delete ${e.title}`} onClick={del}><Icon name="trash" /></button></>}
      </div>
    </div>)
}
