import { useState } from 'react'
import { WEB } from './hooks'
import { Icon, Modal } from './ui'

type Key = [keys: string[], does: string, desktop?: true]
const KEYS: { title: string; icon: string; note?: string; keys: Key[] }[] = [
  { title: 'Anywhere in the app', icon: 'search', keys: [[['Ctrl', 'K'], 'Search tasks, work, projects and pages'], [['N'], 'Go to the bar at the top'], [['T'], 'New task'], [['/'], 'Search all entries'], [['?'], 'Open this help'], [['Esc'], 'Close a window or cancel']] },
  { title: 'In the bar and the forms', icon: 'timer', keys: [[['Enter'], 'Start the timer, or log it if a time is filled in'], [['Shift', 'Enter'], 'In the full form: start a timer instead'], [['↑', '↓'], 'In a time box: 1 minute (Shift: 15, Ctrl: 1 second)'], [['Ctrl', 'M'], 'Speak instead of typing', true]] },
  { title: 'On a calendar block', icon: 'calendar', keys: [[['Alt', '↑ ↓'], 'Move it by 15 minutes'], [['Alt', 'Shift', '↑ ↓'], 'Make it longer or shorter'], [['Alt', '← →'], 'Move it to another day (Week)']] },
  { title: 'From any other program', icon: 'switch', note: 'You can change these in Settings.', keys: [[['Ctrl', 'Alt', 'T'], 'Start or stop the timer', true], [['Ctrl', 'Alt', 'S'], 'Switch to another task', true], [['Ctrl', 'Alt', 'L'], 'Log something quickly', true]] }
]
const TOPICS: { title: string; icon: string; points: [string, string][] }[] = [
  { title: 'Your day', icon: 'home', points: [['Check in and out', 'mark when you were at work. Breaks are taken off.'], ['Logged', 'is what you recorded. Not logged is the rest, and one click fills it.'], ['Shared time', 'Two tasks at once split the time, so the total stays right.']] },
  { title: 'Logging work', icon: 'timer', points: [['Timer', 'One runs at a time. Switch in the bar at the top and pin the tasks you return to.'], ['Without the timer', 'Type a length such as 45m, or a start and an end.'], ['Background', 'is for a build or a long test. It adds no hours.']] },
  { title: 'Tasks', icon: 'tasks', points: [['A task', 'is what you plan. Press Start and its time lands in your timesheet.'], ['My day', 'holds the tasks you picked for today.'], ['Personal', 'tasks never count as work and never reach a report.']] },
  { title: 'Calendar and plans', icon: 'calendar', points: [['Drag', 'over free time to log it. Drag a block to move it, or its edge to stretch it.'], ['Dashed blocks', 'are plans. They count only after you say you did them.'], ['The hours shown', 'start at 09:00 unless you change it, and grow with your day.']] },
  { title: 'Projects, tags and people', icon: 'library', points: [['Tags', 'Type #name while adding a task, or a new word in any Tags field.'], ['People', 'are your own notes about who asked or who does it. Nobody else sees them.'], ['Tracked in', 'turns ticket numbers into links.']] },
  { title: 'Your data', icon: 'database', points: WEB ? [['Backup', 'A copy is made every day. Settings gives you a full copy at any time.'], ['Devices', 'Everything signed in to your account stays in step.'], ['Deleted work', 'stays in Trash for 30 days.']] : [['Backup', 'It stays on this PC, with a copy made every day.'], ['Website', 'Connect your account in Settings and both show the same.'], ['Deleted work', 'stays in Trash for 30 days.']] }
]
/** In-app help: the shortcuts by place, and the few ideas that are not obvious. */
export function Help({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'keys' | 'how'>('keys')
  const groups = KEYS.map(g => ({ ...g, keys: g.keys.filter(k => !WEB || !k[2]) })).filter(g => g.keys.length)
  return <Modal title="Help and shortcuts" onClose={onClose} width={940}>
    <div className="tabs" role="tablist">{([['keys', 'Shortcuts'], ['how', 'How it works']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'keys' ? <div className="helpkeys">{groups.map(g => <section key={g.title}><h3><Icon name={g.icon} size={16} /> {g.title}</h3>{g.note && <p className="mute small">{g.note}</p>}
        <dl>{g.keys.map(([k, d]) => <div key={d}><dt>{d}</dt><dd>{k.map(x => <kbd key={x}>{x}</kbd>)}</dd></div>)}</dl></section>)}</div>
      : <div className="helphow">{TOPICS.map(t => <section key={t.title}><h3><Icon name={t.icon} size={16} /> {t.title}</h3>{t.points.map(([b, x]) => <p key={b}><b>{b}</b> {x}</p>)}</section>)}</div>}
  </Modal>
}
