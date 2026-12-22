import { useState } from 'react'
import { call, useData, hm, pct, cmd } from './hooks'
import { Icon, Modal, useToast } from './ui'
import { EntryForm } from './EntryForm'

/** Check-out confirmation: shows the day's numbers, warns about unlogged time, collects the summary + mood. */
export function CheckOutModal({ onClose }: { onClose: () => void }) {
  const [t] = useData<any>('today'); const toast = useToast()
  const [summary, setSummary] = useState(''); const [mood, setMood] = useState<number | null>(null); const [gap, setGap] = useState(false)
  if (!t) return null
  const gapMin = Math.max(0, t.presentMin - t.loggedMin)
  async function go() { await call('checkOut', summary || undefined, mood); toast(`Checked out · ${hm(t.presentMin)} present`, { kind: 'ok', undo: () => call('reopenDay').then(() => toast('Day reopened (a timer that was stopped stays stopped)')) }); onClose() }
  if (gap) return (
    <Modal title="Log the unlogged time" onClose={() => setGap(false)}>
      <EntryForm initial={{ minutes: gapMin }} allowTimer={false} onDone={() => setGap(false)} /></Modal>)
  return (
    <Modal title="Check out" onClose={onClose} width={520}>
      <div className="stats" style={{ marginBottom: 10 }}>
        <div className="stat"><span>Present</span><b>{hm(t.presentMin)}</b><small>target {hm(t.targetMin)}</small></div>
        <div className="stat"><span>Logged</span><b>{hm(t.loggedMin)}</b><small>coverage {pct(t.coverage)}</small></div></div>
      {gapMin > 30 && <div className="banner"><Icon name="alert" /> {hm(gapMin)} present but not logged.
        <button className="link" onClick={() => setGap(true)}>Log it now</button></div>}
      <label>How did the day go? (optional)<textarea rows={3} autoFocus value={summary} onChange={e => setSummary(e.target.value)} placeholder="Key outcomes, blockers, what's next…" /></label>
      <div className="row mood" style={{ margin: '10px 0' }}><span className="mute small">Mood</span>
        {[1, 2, 3, 4, 5].map(n => <button key={n} className={(mood ?? 0) >= n ? 'on' : ''} aria-label={`Mood ${n} of 5`} onClick={() => setMood(mood === n ? null : n)}><Icon name="star" size={20} fill={(mood ?? 0) >= n} /></button>)}</div>
      <div className="row"><button className="btn pri" onClick={go}>Check out</button><button className="btn ghost" onClick={onClose}>Cancel</button></div>
    </Modal>)
}
export { cmd }
