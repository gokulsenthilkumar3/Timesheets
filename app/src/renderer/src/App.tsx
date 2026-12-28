import { useEffect, useMemo, useState } from 'react'
import { Today } from './pages/Today'
import { Tasks } from './pages/Tasks'
import { Week } from './pages/Week'
import { Entries } from './pages/Entries'
import { Insights } from './pages/Insights'
import { Achievements, Reviews } from './pages/Reviews'
import { Reports } from './pages/Reports'
import { Settings } from './pages/Settings'
import { Day } from './pages/Day'
import { Palette, Command } from './Palette'
import { Onboarding } from './Onboarding'
import { IdlePrompt } from './IdlePrompt'
import { Help } from './Help'
import { CheckOutModal } from './CheckOut'
import { Switcher } from './Switcher'
import { ZoneWarning } from './WebSettings'
import { Icon, Modal, useToast } from './ui'
import { call, cmd, ymd, WEB } from './hooks'
import { SyncLine } from './SyncSettings'
import { getThemePref, setThemePref, resolvedTheme } from './theme'
import icon from '../../../resources/icon.png'

const PAGES = [
  ['today', 'Today', 'home', Today], ['tasks', 'Tasks', 'check', Tasks], ['day', 'Day log', 'calendar', Today], ['week', 'Week', 'grid', Week], ['entries', 'Entries', 'list', Entries], ['insights', 'Insights', 'chart', Insights],
  ['achievements', 'Achievements', 'trophy', Achievements], ['reviews', 'Reviews', 'book', Reviews], ['reports', 'Reports', 'file', Reports], ['settings', 'Settings', 'cog', Settings]
] as const
type Key = (typeof PAGES)[number][0]

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

export function App() {
  const [page, setPage] = useState<Key>('today'); const [dayDate, setDayDate] = useState(ymd())
  const [help, setHelp] = useState(false); const [pal, setPal] = useState(false); const [checkout, setCheckout] = useState(false); const [onboard, setOnboard] = useState(false)
  const [sw, setSw] = useState(false); const [more, setMore] = useState(false)      // more = the phone menu
  const [, setTheme] = useState(0); const toast = useToast()
  const go = (p: Key, after?: string) => { setPage(p); if (after) setTimeout(() => window.dispatchEvent(new Event(after)), 60) }

  useEffect(() => window.ts.onNavigate(p => PAGES.some(x => x[0] === p) && setPage(p as Key)), [])
  // a reminder fired: offer Snooze / Log now right in the app (Windows toasts cannot carry buttons for us)
  useEffect(() => window.ts.onReminder(due => {
    const ids = due.map(d => d.id); const what = due.map(d => d.label || d.kind).join(' · ')
    toast(what, { kind: 'info', actions: [{ label: 'Snooze 10 min', run: () => { call('snoozeReminders', ids, 10).then(() => toast('Snoozed for 10 minutes')) } }, { label: 'Log now', run: () => go('today', 'ts-focus-quicklog') }] })
  }), [])
  useEffect(() => window.ts.web?.onSwitch(setSw), [])
  useEffect(() => { call<Record<string, string>>('getSettings').then(s => !s.onboarded && setOnboard(true)) }, [])
  useEffect(() => { const h = () => setTheme(x => x + 1); window.addEventListener('ts-theme', h); return () => window.removeEventListener('ts-theme', h) }, [])
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d.name === 'checkout') setCheckout(true); else if (d.name === 'openday') { setDayDate(d.detail || ymd()); setPage('day') } else if (d.name === 'goto' && PAGES.some(x => x[0] === d.detail)) setPage(d.detail) }
    window.addEventListener('ts-cmd', h); return () => window.removeEventListener('ts-cmd', h)
  }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPal(p => !p); return }
      if (typing(e.target) || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === 'n') { e.preventDefault(); go('today', 'ts-focus-quicklog') }
      else if (e.key === 't') { e.preventDefault(); go('tasks', 'ts-focus-task') }
      else if (e.key === '?') { e.preventDefault(); setHelp(true) }
      else if (e.key === '/') { e.preventDefault(); go('entries', 'ts-focus-search') }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])

  const commands = useMemo<Command[]>(() => [
    ...PAGES.map(([k, label, ic]) => ({ id: 'go-' + k, label: `Go to ${label}`, icon: ic, run: () => setPage(k) })),
    { id: 'daylog', label: 'Open the day log (hour by hour)', icon: 'calendar', run: () => { setDayDate(ymd()); setPage('day') } },
    { id: 'new', label: 'New entry', icon: 'plus', hint: 'N', run: () => go('today', 'ts-focus-quicklog') },
    { id: 'task', label: 'New task', icon: 'check', hint: 'T', run: () => go('tasks', 'ts-focus-task') },
    { id: 'dictate', label: 'Dictate an entry (voice)', icon: 'mic', hint: 'Ctrl M', run: () => go('today', 'ts-dictate'), desktop: true },
    { id: 'toggle', label: 'Start / stop timer (continues the last task)', icon: 'play', hint: WEB ? undefined : 'Ctrl Alt T', run: () => call('toggleTimer').then((r: any) => toast(r.action === 'started' ? `Timer started: ${r.title}` : r.action === 'stopped' ? `Timer stopped: ${r.title}` : 'Nothing to continue yet', { kind: 'ok' })) },
    { id: 'switch', label: 'Switch task…', icon: 'play', hint: WEB ? undefined : 'Ctrl Alt S', run: () => window.ts.openSwitch() },
    { id: 'help', label: 'Help and keyboard shortcuts', icon: 'book', hint: '?', run: () => setHelp(true) },
    { id: 'in', label: 'Check in', icon: 'play', run: () => call('checkIn').then(() => toast('Checked in', { kind: 'ok' })) },
    { id: 'out', label: 'Check out…', icon: 'check', run: () => setCheckout(true) },
    { id: 'brk', label: 'Start / end break', icon: 'coffee', run: async () => { const t = await call('today'); await call(t.onBreak ? 'endBreak' : 'startBreak') } },
    { id: 'stop', label: 'Stop running timer', icon: 'stop', run: () => call('stopTimer').then(() => toast('Timer stopped')) },
    { id: 'theme', label: 'Toggle light / dark theme', icon: 'sun', run: () => setThemePref(resolvedTheme() === 'dark' ? 'light' : 'dark') },
    { id: 'lock', label: 'Lock now', icon: 'lock', run: () => window.ts.lockNow(), desktop: true }
  ].filter(c => !WEB || !('desktop' in c)), [])

  const Page = PAGES.find(p => p[0] === page)![3] as React.ComponentType
  useEffect(() => { document.title = `${PAGES.find(p => p[0] === page)![1]} · Timesheets` }, [page])
  const dark = resolvedTheme() === 'dark'
  return (
    <div className="app">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <nav aria-label="Main" className={more ? 'open' : ''} onClick={e => (e.target as HTMLElement).closest('button.nav:not(.moreb)') && setMore(false)}>
        <div className="brand"><img src={icon} alt="" /><span>Timesheets</span></div>
        {PAGES.map(([k, label, ic], i) => <button key={k} className={'nav' + (k === page ? ' on' : '') + (i > 3 ? ' extra' : '')} aria-current={k === page ? 'page' : undefined} title={label} onClick={() => { if (k === 'day') setDayDate(ymd()); setPage(k) }}><Icon name={ic} size={17} /><span className="lbl">{label}</span></button>)}
        <button className={'nav moreb' + (PAGES.findIndex(p => p[0] === page) > 3 ? ' on' : '')} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" size={17} /><span className="lbl">More</span></button>
        <div className="foot">
          <button className="nav" title="Command palette (Ctrl+K)" onClick={() => setPal(true)}><Icon name="cmd" size={17} /><span className="lbl">Commands <kbd>Ctrl K</kbd></span></button>
          <button className="nav" title="Help and shortcuts (?)" onClick={() => setHelp(true)}><Icon name="book" size={17} /><span className="lbl">Help <kbd>?</kbd></span></button>
          <button className="nav" title="Toggle theme" onClick={() => setThemePref(dark ? 'light' : 'dark')}><Icon name={dark ? 'sun' : 'moon'} size={17} /><span className="lbl">{dark ? 'Light' : 'Dark'} theme</span></button>
          {WEB ? <span className="who" title={window.ts.web!.email}>{window.ts.web!.email}</span> : <SyncLine open={() => { sessionStorage.setItem('settings-tab', 'sync'); go('settings'); window.dispatchEvent(new Event('ts-sync-tab')) }} />}
        </div>
      </nav>
      {more && <div className="scrim" onClick={() => setMore(false)} />}
      <main id="main" tabIndex={-1}><div className={'page' + (page === 'tasks' ? ' wide' : '')}>{WEB && <ZoneWarning />}{page === 'day' ? <Day date={dayDate} onDate={setDayDate} /> : <Page />}</div></main>
      {help && <Help onClose={() => setHelp(false)} />}
      {pal && <Palette commands={commands} onClose={() => setPal(false)} />}
      {checkout && <CheckOutModal onClose={() => setCheckout(false)} />}
      {sw && <Modal title="Switch task" onClose={() => setSw(false)} width={520}><Switcher embedded /></Modal>}
      {!onboard && !WEB && <IdlePrompt />}
      {onboard && <Onboarding onDone={() => setOnboard(false)} />}
    </div>
  )
}
export { cmd }
