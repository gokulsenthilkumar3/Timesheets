import { useEffect, useMemo, useState } from 'react'
import { Today } from './pages/Today'
import { Tasks } from './pages/Tasks'
import { Week } from './pages/Week'
import { Entries } from './pages/Entries'
import { Insights } from './pages/Insights'
import { Achievements, Goals, Reviews } from './pages/Reviews'
import { Categories, People, Projects, Tags, Tools } from './pages/Library'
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
import { Logo } from './icons'
import { call, cmd, useData, ymd, WEB } from './hooks'
import { SyncLine } from './SyncSettings'
import { setThemePref, resolvedTheme } from './theme'

const PAGES = [
  ['today', 'Today', 'home', Today], ['tasks', 'Tasks', 'tasks', Tasks], ['day', 'Day', 'day', Today], ['week', 'Week', 'table', Week], ['entries', 'All entries', 'list', Entries], ['insights', 'Insights', 'chart', Insights],
  ['reviews', 'Weekly review', 'book', Reviews], ['goals', 'Goals', 'target', Goals], ['achievements', 'Achievements', 'trophy', Achievements], ['reports', 'Reports', 'file', Reports],
  ['projects', 'Projects', 'folder', Projects], ['categories', 'Categories', 'shapes', Categories], ['tags', 'Tags', 'tag', Tags], ['tools', 'Tracked in', 'tool', Tools], ['people', 'People', 'user', People], ['settings', 'Settings', 'cog', Settings]
] as const
type Key = (typeof PAGES)[number][0]
/** The menu. The pages of every place stay listed under it (a place can be folded, and stays so); where the menu is only icons (or a phone), they are tabs above the page. */
const PLACES: { label: string; icon: string; pages: Key[]; gap?: boolean }[] = [
  { label: 'Today', icon: 'home', pages: ['today'] }, { label: 'Tasks', icon: 'tasks', pages: ['tasks'] }, { label: 'Timesheet', icon: 'timesheet', pages: ['day', 'week', 'entries'] },
  { label: 'Insights', icon: 'chart', pages: ['insights'], gap: true }, { label: 'Review', icon: 'book', pages: ['reviews', 'goals', 'achievements', 'reports'] },
  { label: 'Projects & tags', icon: 'library', pages: ['projects', 'categories', 'tags', 'tools', 'people'], gap: true }, { label: 'Settings', icon: 'cog', pages: ['settings'] }
]
/** The address names the page (#/week, #/day/2026-12-28), so Back, Forward, refresh and bookmarks work. */
const address = (p: Key, date: string) => '#/' + p + (p === 'day' && date !== ymd() ? '/' + date : '')
function fromAddress(): { page: Key; date: string } { const [, p, d] = location.hash.split('/'); const ok = PAGES.some(x => x[0] === p) && location.hash.startsWith('#/'); return { page: ok ? p as Key : 'today', date: ok && isRealDate(d) ? d : ymd() } }
const isRealDate = (d?: string): d is string => !!d && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(+new Date(d + 'T00:00')) && ymd(new Date(d + 'T00:00')) === d

/** How many of my tasks are due today or late. */
function Due() {
  const [b] = useData<any>('listTasks'); const l = (b?.tasks ?? []).filter((t: any) => !t.completed_at && !t.assignee && t.due_date && t.due_date <= ymd()), late = l.some((t: any) => t.due_date < ymd())
  return l.length ? <span className={'badge' + (late ? ' late' : '')} title={`${l.length} due today or late`}>{l.length}<span className="sr"> due today or late</span></span> : null
}

const FOLD = 'ts.menu', folded = (): string[] => { try { const l = JSON.parse(localStorage.getItem(FOLD) ?? '[]'); return Array.isArray(l) ? l : [] } catch { return [] } }
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

export function App() {
  const [page, setPage] = useState<Key>(() => fromAddress().page); const [dayDate, setDayDate] = useState(() => fromAddress().date)
  const [help, setHelp] = useState(false); const [pal, setPal] = useState(false); const [checkout, setCheckout] = useState(false); const [onboard, setOnboard] = useState(false)
  const [sw, setSw] = useState(false); const [more, setMore] = useState(false)      // more = the phone menu
  const [, setTheme] = useState(0); const [shut, setShut0] = useState(folded); const fold = (l: string) => setShut0(o => { const n = o.includes(l) ? o.filter(x => x !== l) : [...o, l]; localStorage.setItem(FOLD, JSON.stringify(n)); return n })
  const toast = useToast()
  /** The bar is on every page, except on a phone, where it lives on Today. */
  const focusBar = () => (window.innerWidth <= 640 ? go('today', 'ts-focus-quicklog') : window.dispatchEvent(new Event('ts-focus-quicklog')))
  const go = (p: Key, after?: string) => { setPage(p); if (after) setTimeout(() => window.dispatchEvent(new Event(after)), 60) }

  useEffect(() => { const h = address(page, dayDate); if (location.hash === h) return; if (location.hash.startsWith('#/')) history.pushState(null, '', h); else history.replaceState(null, '', h) }, [page, dayDate])
  useEffect(() => { const h = () => { const a = fromAddress(); setPage(a.page); setDayDate(a.date) }; window.addEventListener('popstate', h); return () => window.removeEventListener('popstate', h) }, [])
  useEffect(() => { document.getElementById('main')?.scrollTo(0, 0) }, [page])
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
    const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d.name === 'checkout') setCheckout(true); else if (d.name === 'log') focusBar(); else if (d.name === 'newtask') go('tasks', 'ts-focus-task'); else if (d.name === 'openday') { setDayDate(d.detail || ymd()); setPage('day') } else if (d.name === 'goto' && PAGES.some(x => x[0] === d.detail)) setPage(d.detail) }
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
    { id: 'daylog', label: 'Open today hour by hour', icon: 'day', run: () => { setDayDate(ymd()); setPage('day') } },
    { id: 'new', label: 'Start or log something', icon: 'plus', hint: 'N', run: () => focusBar() },
    { id: 'task', label: 'New task', icon: 'tasks', hint: 'T', run: () => go('tasks', 'ts-focus-task') },
    { id: 'dictate', label: 'Dictate an entry (voice)', icon: 'mic', hint: 'Ctrl M', run: () => window.dispatchEvent(new Event('ts-dictate')), desktop: true },
    { id: 'toggle', label: 'Start / stop timer (continues the last task)', icon: 'timer', hint: WEB ? undefined : 'Ctrl Alt T', run: () => call('toggleTimer').then((r: any) => toast(r.action === 'started' ? `Timer started: ${r.title}` : r.action === 'stopped' ? `Timer stopped: ${r.title}` : 'Nothing to continue yet', { kind: 'ok' })) },
    { id: 'switch', label: 'Switch task…', icon: 'switch', hint: WEB ? undefined : 'Ctrl Alt S', run: () => window.ts.openSwitch() },
    { id: 'help', label: 'Help and keyboard shortcuts', icon: 'help', hint: '?', run: () => setHelp(true) },
    { id: 'in', label: 'Check in', icon: 'login', run: () => call('checkIn').then(() => toast('Checked in', { kind: 'ok' })) },
    { id: 'out', label: 'Check out…', icon: 'logout', run: () => setCheckout(true) },
    { id: 'brk', label: 'Start / end break', icon: 'coffee', run: async () => { const t = await call('today'); await call(t.onBreak ? 'endBreak' : 'startBreak') } },
    { id: 'stop', label: 'Stop running timer', icon: 'stop', run: () => call('stopTimer').then(() => toast('Timer stopped')) },
    { id: 'theme', label: 'Toggle light / dark theme', icon: 'sun', run: () => setThemePref(resolvedTheme() === 'dark' ? 'light' : 'dark') },
    { id: 'lock', label: 'Lock now', icon: 'lock', run: () => window.ts.lockNow(), desktop: true }
  ].filter(c => !WEB || !('desktop' in c)), [])

  const place = PLACES.find(p => p.pages.includes(page))!
  const open = (k: Key) => { if (k === 'day') setDayDate(ymd()); setPage(k) }
  const Page = PAGES.find(p => p[0] === page)![3] as React.ComponentType
  useEffect(() => { document.title = `${PAGES.find(p => p[0] === page)![1]} · Timesheets` }, [page])
  const dark = resolvedTheme() === 'dark'
  return (
    <div className="app">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <nav aria-label="Main" className={more ? 'open' : ''} onClick={e => (e.target as HTMLElement).closest('button.nav:not(.moreb)') && setMore(false)}>
        <div className="brand"><Logo size={26} /><span>Timesheets</span></div>
        <button className="nav find extra" title="Search tasks, work, projects, pages and actions (Ctrl+K)" onClick={() => setPal(true)}><Icon name="search" size={17} /><span className="lbl">Search <kbd>Ctrl K</kbd></span></button>
        <div className="places">{PLACES.map((p, i) => { const many = p.pages.length > 1, here = p === place, closed = shut.includes(p.label); return <div key={p.label} className={'place' + (p.gap ? ' gap' : '')}><div className="navrow"><button className={'nav' + (here ? ' on' : '') + (here && many && !closed ? ' has' : '') + (i > 3 ? ' extra' : '')} aria-current={here ? (many ? 'true' : 'page') : undefined} title={p.label} onClick={() => { if (!here) open(p.pages[0]) }}><Icon name={p.icon} size={18} /><span className="lbl">{p.label}</span>{p.label === 'Tasks' && <Due />}</button>
            {many && <button className="foldb" aria-expanded={!closed} aria-label={`${closed ? 'Show' : 'Hide'} the pages of ${p.label}`} title={closed ? 'Show pages' : 'Hide pages'} onClick={() => fold(p.label)}><Icon name={closed ? 'chevR' : 'chevD'} size={14} /></button>}</div>
          {many && !closed && <div className="subs2">{p.pages.map(k => <button key={k} className={'nav sub' + (k === page ? ' cur' : '')} aria-current={k === page ? 'page' : undefined} onClick={() => open(k)}><span className="lbl">{PAGES.find(x => x[0] === k)![1]}</span></button>)}</div>}</div> })}</div>
        <button className={'nav moreb' + (PLACES.indexOf(place) > 3 ? ' on' : '')} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" size={17} /><span className="lbl">More</span></button>
        <div className="foot">
          <button className="nav" title="Help and shortcuts (?)" onClick={() => setHelp(true)}><Icon name="help" size={17} /><span className="lbl">Help <kbd>?</kbd></span></button>
          <button className="nav" title="Toggle theme" onClick={() => { const f = () => setThemePref(dark ? 'light' : 'dark'); 'startViewTransition' in document && !matchMedia('(prefers-reduced-motion:reduce)').matches ? (document as any).startViewTransition(f) : f() }}><Icon name={dark ? 'sun' : 'moon'} size={17} /><span className="lbl">{dark ? 'Light' : 'Dark'} theme</span></button>
          {WEB ? <span className="who" title={window.ts.web!.email}>{window.ts.web!.email}</span> : <SyncLine open={() => { sessionStorage.setItem('settings-tab', 'sync'); go('settings'); window.dispatchEvent(new Event('ts-sync-tab')) }} />}
        </div>
      </nav>
      {more && <div className="scrim" onClick={() => setMore(false)} />}
      <div className={'content' + (page === 'today' ? ' home' : '')}><TimerBar /><main id="main" tabIndex={-1}><div className={'page' + (page === 'reports' ? ' doc' : page === 'settings' ? ' setp' : '')} key={page}>{WEB && <ZoneWarning />}
        {place.pages.length > 1 && <div className="subnav" role="group" aria-label={place.label}>{place.pages.map(k => <button key={k} aria-pressed={k === page} className={k === page ? 'on' : ''} onClick={() => open(k)}>{PAGES.find(p => p[0] === k)![1]}</button>)}</div>}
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
