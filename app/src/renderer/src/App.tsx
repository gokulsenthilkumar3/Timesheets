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
import { TimerBar } from './TimerBar'
import { ZoneWarning } from './WebSettings'
import { Icon, Modal, useToast } from './ui'
import { call, cmd, ymd, WEB } from './hooks'
import { SyncLine } from './SyncSettings'
import { getThemePref, setThemePref, resolvedTheme } from './theme'
import icon from '../../../resources/icon.png'

const PAGES = [
  ['today', 'Today', 'home', Today], ['tasks', 'Tasks', 'check', Tasks], ['day', 'Day', 'calendar', Today], ['week', 'Week', 'grid', Week], ['entries', 'All entries', 'list', Entries], ['insights', 'Insights', 'chart', Insights],
  ['reviews', 'Weekly review', 'book', Reviews], ['achievements', 'Achievements', 'trophy', Achievements], ['reports', 'Report', 'file', Reports], ['settings', 'Settings', 'cog', Settings]
] as const
type Key = (typeof PAGES)[number][0]
/** The menu. A place with several pages shows them as tabs. */
const PLACES: { label: string; icon: string; pages: Key[] }[] = [
  { label: 'Today', icon: 'home', pages: ['today'] }, { label: 'Tasks', icon: 'check', pages: ['tasks'] }, { label: 'Timesheet', icon: 'calendar', pages: ['day', 'week', 'entries'] },
  { label: 'Insights', icon: 'chart', pages: ['insights'] }, { label: 'Review', icon: 'book', pages: ['reviews', 'achievements', 'reports'] }, { label: 'Settings', icon: 'cog', pages: ['settings'] }
]

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

export function App() {
  const [page, setPage] = useState<Key>('today'); const [dayDate, setDayDate] = useState(ymd())
  const [help, setHelp] = useState(false); const [pal, setPal] = useState(false); const [checkout, setCheckout] = useState(false); const [onboard, setOnboard] = useState(false)
  const [sw, setSw] = useState(false); const [more, setMore] = useState(false)      // more = the phone menu
  const [, setTheme] = useState(0); const toast = useToast()
  /** The bar is on every page, except on a phone, where it lives on Today. */
  const focusBar = () => (window.innerWidth <= 640 ? go('today', 'ts-focus-quicklog') : window.dispatchEvent(new Event('ts-focus-quicklog')))
  const go = (p: Key, after?: string) => { setPage(p); if (after) setTimeout(() => window.dispatchEvent(new Event(after)), 60) }

  useEffect(() => window.ts.onNavigate(p => PAGES.some(x => x[0] === p) && setPage(p as Key)), [])
  // a reminder fired: offer Snooze / Log now right in the app (Windows toasts cannot carry buttons for us)
  useEffect(() => window.ts.onReminder(due => {
    const ids = due.map(d => d.id); const what = due.map(d => d.label || d.kind).join(' · ')
    toast(what, { kind: 'info', actions: [{ label: 'Snooze 10 min', run: () => { call('snoozeReminders', ids, 10).then(() => toast('Snoozed for 10 minutes')) } }, { label: 'Log now', run: () => focusBar() }] })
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
      if (e.key === 'n') { e.preventDefault(); focusBar() }
      else if (e.key === 't') { e.preventDefault(); go('tasks', 'ts-focus-task') }
      else if (e.key === '?') { e.preventDefault(); setHelp(true) }
      else if (e.key === '/') { e.preventDefault(); go('entries', 'ts-focus-search') }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])

  const commands = useMemo<Command[]>(() => [
    ...PAGES.map(([k, label, ic]) => ({ id: 'go-' + k, label: `Go to ${label}`, icon: ic, run: () => setPage(k) })),
    { id: 'daylog', label: 'Open today hour by hour', icon: 'calendar', run: () => { setDayDate(ymd()); setPage('day') } },
    { id: 'new', label: 'Start or log something', icon: 'plus', hint: 'N', run: () => focusBar() },
    { id: 'task', label: 'New task', icon: 'check', hint: 'T', run: () => go('tasks', 'ts-focus-task') },
    { id: 'dictate', label: 'Dictate an entry (voice)', icon: 'mic', hint: 'Ctrl M', run: () => window.dispatchEvent(new Event('ts-dictate')), desktop: true },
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

  const place = PLACES.find(p => p.pages.includes(page))!
  const Page = PAGES.find(p => p[0] === page)![3] as React.ComponentType
  useEffect(() => { document.title = `${PAGES.find(p => p[0] === page)![1]} · Timesheets` }, [page])
  const dark = resolvedTheme() === 'dark'
  return (
    <div className="app">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <nav aria-label="Main" className={more ? 'open' : ''} onClick={e => (e.target as HTMLElement).closest('button.nav:not(.moreb)') && setMore(false)}>
        <div className="brand"><img src={icon} alt="" /><span>Timesheets</span></div>
        {PLACES.map((p, i) => <button key={p.label} className={'nav' + (p === place ? ' on' : '') + (i > 3 ? ' extra' : '')} aria-current={p === place ? 'page' : undefined} title={p.label} onClick={() => { if (p.pages[0] === 'day') setDayDate(ymd()); setPage(p.pages[0]) }}><Icon name={p.icon} size={17} /><span className="lbl">{p.label}</span></button>)}
        <button className={'nav moreb' + (PLACES.indexOf(place) > 3 ? ' on' : '')} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" size={17} /><span className="lbl">More</span></button>
        <div className="foot">
          <button className="nav" title="Command palette (Ctrl+K)" onClick={() => setPal(true)}><Icon name="cmd" size={17} /><span className="lbl">Commands <kbd>Ctrl K</kbd></span></button>
          <button className="nav" title="Help and shortcuts (?)" onClick={() => setHelp(true)}><Icon name="book" size={17} /><span className="lbl">Help <kbd>?</kbd></span></button>
          <button className="nav" title="Toggle theme" onClick={() => setThemePref(dark ? 'light' : 'dark')}><Icon name={dark ? 'sun' : 'moon'} size={17} /><span className="lbl">{dark ? 'Light' : 'Dark'} theme</span></button>
          {WEB ? <span className="who" title={window.ts.web!.email}>{window.ts.web!.email}</span> : <SyncLine open={() => { sessionStorage.setItem('settings-tab', 'sync'); go('settings'); window.dispatchEvent(new Event('ts-sync-tab')) }} />}
        </div>
      </nav>
      {more && <div className="scrim" onClick={() => setMore(false)} />}
      <div className={'content' + (page === 'today' ? ' home' : '')}><TimerBar /><main id="main" tabIndex={-1}><div className={'page' + (page === 'tasks' ? ' wide' : '')}>{WEB && <ZoneWarning />}
        {place.pages.length > 1 && <div className="subnav" role="group" aria-label={place.label}>{place.pages.map(k => <button key={k} aria-pressed={k === page} className={k === page ? 'on' : ''} onClick={() => { if (k === 'day') setDayDate(ymd()); setPage(k) }}>{PAGES.find(p => p[0] === k)![1]}</button>)}</div>}
        {page === 'day' ? <Day date={dayDate} onDate={setDayDate} /> : <Page />}</div></main></div>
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
