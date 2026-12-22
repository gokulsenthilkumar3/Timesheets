import { useCallback, useEffect, useState } from 'react'
import { fmtDur } from '../../core/time'
import { EntryForm } from './EntryForm'
import { call, clockS, reportError } from './hooks'
import { Icon, Modal, useToast } from './ui'

interface Away { id: string; start: string; end: string; seconds: number; timer: { entry_id: number; title: string } | null }

/** "Welcome back": asks what to do with time the user was away. Closing it (Esc / ×) keeps the time, so nothing is ever removed by accident. */
export function IdlePrompt() {
  const toast = useToast()
  const [list, setList] = useState<Away[]>([]); const [logging, setLogging] = useState<Away | null>(null)
  const load = useCallback(() => { call<Away[]>('getIdlePending').then(setList).catch(reportError) }, [])
  useEffect(() => { load(); return window.ts.onIdle(load) }, [load])
  const it = list[0]
  if (!it && !logging) return null
  const same = it && it.start.slice(0, 10) === it.end.slice(0, 10)
  const answer = async (action: 'keep' | 'discard' | 'break', msg: string) => {
    try { const rest = await call<Away[]>('resolveIdle', it.id, action); setList(rest); toast(msg, { kind: 'ok', undo: undefined }) } catch (e) { reportError(e) }
  }
  const startD = it ? new Date(it.start) : null; const endD = it ? new Date(it.end) : null
  const d2 = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return <>
    {it && !logging && <Modal title="Welcome back" onClose={() => answer('keep', 'Kept the time')} width={520}>
      <p style={{ marginTop: 0 }}>You were away for <b>{fmtDur(it.seconds)}</b>
        <span className="mute"> ({clockS(it.start)} → {clockS(it.end)}{same ? '' : ', over midnight'})</span>.</p>
      {it.timer ? <p className="mute">Your timer <b>{it.timer.title}</b> kept running. What should happen to that time?</p>
        : <p className="mute">You were checked in, so it counts as present time. What should happen to it?</p>}
      {list.length > 1 && <p className="mute small">{list.length - 1} more to answer after this one.</p>}
      <div className="grid" style={{ gridTemplateColumns: '1fr' }}>
        <button className="btn pri" autoFocus onClick={() => answer('keep', 'Kept the time')}><Icon name="check" /> Keep it (I was working)</button>
        {it.timer && <button className="btn" onClick={() => answer('discard', `Removed ${fmtDur(it.seconds)} from the timer`)}><Icon name="undo" /> Remove it from the timer</button>}
        <button className="btn" onClick={() => answer('break', 'Recorded as a break')}><Icon name="coffee" /> It was a break {it.timer ? '(remove from timer)' : '(not present time)'}</button>
        {same && <button className="btn" onClick={async () => { try { if (it.timer) await call('resolveIdle', it.id, 'discard'); else await call('resolveIdle', it.id, 'keep'); setLogging(it); setList(await call<Away[]>('getIdlePending')) } catch (e) { reportError(e) } }}><Icon name="plus" /> I did something else, log it…</button>}
      </div>
      <p className="mute small" style={{ marginBottom: 0 }}>Esc keeps the time unchanged. Keyboard and mouse only are watched, so calls and reading can look like “away”: set the delay in Settings.</p>
    </Modal>}
    {logging && startD && endD && <Modal title="Log what you did" onClose={() => setLogging(null)}>
      <EntryForm initial={{ local_date: d2(startD), presetSession: { date: d2(startD), start: clockS(logging.start), end: clockS(logging.end) } }} allowTimer={false} onDone={() => setLogging(null)} /></Modal>}
  </>
}
