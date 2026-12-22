import { call, hm, clock } from './hooks'
import { Dot, Icon, useToast } from './ui'

/**
 * One entry in a list. Semantics: a plain row; the TITLE is the only "open/edit" button (keyboard + screen reader),
 * and Star / Edit / Delete are sibling buttons. Clicking elsewhere on the row is a mouse convenience only.
 */
export function EntryRow({ e, onEdit, trash, onChanged }: { e: any; onEdit?: (e: any) => void; trash?: boolean; onChanged?: () => void }) {
  const toast = useToast()
  const running = e.start_at && !e.end_at
  async function del(ev: React.MouseEvent) {
    ev.stopPropagation(); await call('deleteEntry', e.id)
    toast('Entry deleted', { undo: () => call('restoreEntry', e.id) }); onChanged?.()
  }
  const star = (ev: React.MouseEvent) => { ev.stopPropagation(); call('toggleStar', e.id).then(() => onChanged?.()) }
  return (
    <div className="erow" onClick={() => !trash && onEdit?.(e)}>
      <span style={{ paddingTop: 5 }}><Dot color={e.project_color} size={10} /></span>
      <div style={{ minWidth: 0 }}>
        {trash ? <div className="t">{e.title}</div>
          : <button className="rowtitle" onClick={ev => { ev.stopPropagation(); onEdit?.(e) }}><span className="sr">Edit </span>{e.title}</button>}
        {e.impact && <div className="imp">→ {e.impact}</div>}
        <div>{[e.project, e.category, e.source, e.external_ref].filter(Boolean).map((x: string, i: number) => <span className="pill" key={i}>{x}</span>)}
          {e.tags && e.tags.split(',').map((t: string) => <span className="pill" key={t}>#{t}</span>)}</div>
      </div>
      <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        {running ? <span><i className="dot" />running</span> : <b>{hm(e.minutes)}</b>}
        {e.start_at && <div className="mute small">{clock(e.start_at)}{e.end_at ? '–' + clock(e.end_at) : ''}</div>}
      </div>
      <div className="acts" onClick={ev => ev.stopPropagation()}>
        {trash ? <button className="btn" onClick={() => call('restoreEntry', e.id).then(() => onChanged?.())}><Icon name="undo" /> Restore</button> : <>
          <button className={'iconbtn' + (e.is_achievement ? ' on' : '')} aria-pressed={!!e.is_achievement} aria-label="Achievement" title="Mark as achievement" onClick={star}><Icon name="star" fill={!!e.is_achievement} /></button>
          <button className="iconbtn" title="Edit" aria-label={`Edit ${e.title}`} onClick={() => onEdit?.(e)}><Icon name="edit" /></button>
          <button className="iconbtn danger" title="Delete (can undo)" aria-label={`Delete ${e.title}`} onClick={del}><Icon name="trash" /></button></>}
      </div>
    </div>)
}
