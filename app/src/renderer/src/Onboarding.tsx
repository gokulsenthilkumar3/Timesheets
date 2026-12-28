import { useEffect, useState } from 'react'
import { call, WEB } from './hooks'
import { Modal, TimeInput } from './ui'

/** First-run setup: target hours + reminder times. Shown once (setting `onboarded`). */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [target, setTarget] = useState('8'); const [cin, setCin] = useState('09:30'); const [cout, setCout] = useState('18:30'); const [nudge, setNudge] = useState('90')
  const [rem, setRem] = useState<any[]>([])
  useEffect(() => { call('listReminders').then(setRem) }, [])
  async function finish() {
    for (const r of rem) {
      if (r.kind === 'checkin') await call('saveReminder', { ...r, time_local: cin })
      if (r.kind === 'checkout') await call('saveReminder', { ...r, time_local: cout })
      if (r.kind === 'log_nudge') await call('saveReminder', { ...r, interval_min: Math.max(15, +nudge || 90) })
    }
    await call('setSetting', 'target_hours_per_day', String(+target || 8)); await call('setSetting', 'onboarded', '1'); onDone()
  }
  return (
    <Modal title="Welcome to Timesheets" onClose={() => call('setSetting', 'onboarded', '1').then(onDone)} width={520}>
      <p className="mute" style={{ marginTop: 0 }}>{WEB ? 'Your private work log, on every device.' : 'Private, local, manual.'} A few quick settings so reminders fit your day. You can change all of this later in Settings.</p>
      <div className="grid">
        <label>Target hours per day<input type="number" step="0.5" value={target} onChange={e => setTarget(e.target.value)} /></label>
        <label>Remind me to check in at<TimeInput seconds={false} value={cin} onChange={setCin} /></label>
        <label>Remind me to check out at<TimeInput seconds={false} value={cout} onChange={setCout} /></label>
        <label>Nudge to log every (min)<input type="number" min={15} value={nudge} onChange={e => setNudge(e.target.value)} /></label>
      </div>
      <p className="mute small kbdhint">Tip: {!WEB && <><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> quick-add from anywhere, </>}<kbd>Ctrl</kbd>+<kbd>K</kbd> command palette, <kbd>N</kbd> new entry.</p>
      <div className="row"><button className="btn pri" onClick={finish}>Save and start</button></div>
    </Modal>)
}
