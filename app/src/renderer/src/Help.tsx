import { Icon, Modal } from './ui'
import { WEB } from './hooks'

const KEYS: [string[], string][] = [
  [['Ctrl', 'K'], 'Search: tasks, logged work, projects, every page and action'], [['N'], 'Go to the bar at the top: start something, or log it'], [['T'], 'New task'], [['/'], 'Search entries'], [['?'], 'This help'],
  [['Enter'], 'Start the timer; with a time filled in, log it'], [['Shift', 'Enter'], 'In the full form: start a timer instead of logging'], [['Ctrl', 'M'], 'Dictate with your voice (in a title or details field)'], [['Esc'], 'Close a dialog / cancel a recording'],
  [['Ctrl', 'Alt', 'L'], 'Quick add from anywhere (changeable in Settings)'], [['Ctrl', 'Alt', 'T'], 'Start / stop the timer from anywhere (continues your last task)'],
  [['Ctrl', 'Alt', 'S'], 'Switch task from anywhere: type to search, Enter to switch, Ctrl + 1 to 9 to pick'],
  [['Alt', '↑ ↓'], 'On a calendar block: move it 15 minutes (with Shift: stretch it; ← → in Week: another day)'],
  [['↑', '↓'], 'In a time box: +/- 1 minute (Shift = 15 minutes, Ctrl = 1 second)']
]
/** In-app help: shortcuts and the few ideas that are not obvious. */
export function Help({ onClose }: { onClose: () => void }) {
  return <Modal title="Help and shortcuts" onClose={onClose} width={680}>
    <h3 style={{ marginTop: 0 }}>Keyboard</h3>
    <div className="helpkeys">{KEYS.filter(([k]) => !WEB || !(k.includes('Ctrl') && k.includes('Alt') || k.includes('M'))).map(([k, d]) => <div key={d} className="row" style={{ gap: 10, flexWrap: 'nowrap', marginBottom: 4 }}>
      <span style={{ minWidth: 150, whiteSpace: 'nowrap' }}>{k.map((x, i) => <span key={i}>{i > 0 && ' + '}<kbd>{x}</kbd></span>)}</span><span className="mute">{d}</span></div>)}</div>
    <h3>How it fits together</h3>
    <ul style={{ lineHeight: 1.6, paddingLeft: 18, margin: 0 }}>
      <li><b>Check in / out</b> marks the day. <b>Present</b> time = out minus in minus breaks; <b>Logged</b> = what you recorded; <b>Coverage</b> = logged ÷ present.</li>
      <li>Log with a <b>duration</b> (<code>30m</code>, <code>1h 1m 1s</code>), or a <b>start and end</b> (any two of start / end / duration give the third). Times are 24-hour.</li>
      <li>A task can have several <b>sessions</b>, even on different days: open it and <b>Add session</b>, or press ▶ on it to continue it now.</li>
      <li><b>Several tasks:</b> one timer runs at a time; click the bar at the top and pick another{WEB ? '' : ', or use the tray or the shortcut'}. Pin the ones you return to often.</li>
      <li><b>Tasks</b> are what you plan; entries are time you worked. Press ▶ on a task and the time lands in your timesheet with its project and tags. <b>Personal</b> tasks never count as work.</li>
      {!WEB && <li><b>Website:</b> Settings → Website connects this app to your account, so both show the same. It keeps working without a connection and catches up later.</li>}
      <li><b>People</b> (Projects & tags → People) are the names for “Who does it?” and “Who asked for it?”. They are your own notes: nobody else sees your tasks. Leave a field empty when it is you.</li>
      <li><b>Tags:</b> type <code>#name</code> in “Add a task”, type a new word in any Tags field, or add them under Projects & tags → Tags.</li>
      <li><b>Shared time:</b> when two tasks overlap, the time is split between them so your total stays right. Change the split in Timesheet → Day.</li>
      <li><b>Background:</b> tick it for a build, a long test run or an AI agent. It runs beside your timer and adds no hours.</li>
      <li><b>Calendar</b> (Today, Day and Week → Calendar): drag over free time to log it, drag a block to move it, drag its edge to stretch it. On a phone, hold a block for a moment first.</li>
      <li><b>Plans</b> are the dashed blocks: drag over time still ahead, or drag a task from Today onto the calendar. They never count as worked time; click one to start it, or to say you did it.</li>
      <li><b>Too full:</b> when planned and due work is more than what is left of the day, Today says so. It is only a warning (Settings → General).</li>
      <li><b>Copy the week before</b> (Week) repeats a week as a plan, or as logged time. <b>Reports</b> are saved as PDF{WEB ? ': choose “Save as PDF” in the print window' : ''}.</li>
      <li><b>Projects & tags → Tracked in:</b> give a tool its ticket address and every ticket number becomes a link.</li>
      {!WEB && <><li><b>Away detection</b> asks what to do with time you were idle or locked; Esc keeps it.</li>
      <li><b>Voice</b>: download a model once in Settings → Voice; after that speech is turned into text on this PC and the audio is never stored.</li>
      <li>Everything is stored only on this PC (<code>%APPDATA%\timesheets</code>) and backed up daily. A PIN lock is optional (Settings → Security); it is not disk encryption.</li></>}
      {WEB && <li>Your entries are stored on the server in a database of their own and backed up daily. Settings → Data gives you a full copy at any time.</li>}
      {WEB && <li>Every device signed in to your account stays in step: start a timer on one and stop it on another.</li>}
    </ul>
    <p className="mute small" style={{ marginBottom: 0 }}><Icon name="alert" size={13} /> Deleted entries stay in Trash (Timesheet → All entries → Trash) for 30 days.</p>
  </Modal>
}
