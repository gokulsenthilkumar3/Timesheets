import { useEffect, useState } from 'react'
import { call, WEB } from '../hooks'
import { parseClock } from '../../../core/time'
import { Switch } from '../pickers'
import { Chips, Icon, TimeInput, useToast } from '../ui'
import { getThemePref, setThemePref, ThemePref } from '../theme'
import type { VoiceStatus } from '../global'
import { SyncSettings } from '../SyncSettings'
import { WebAccount, WebData, WebNotify } from '../WebSettings'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const KINDS: Record<string, string> = { checkin: 'Check-in reminder', checkout: 'Check-out reminder', log_nudge: 'Nudge to log', timer_running: 'Timer still running', weekly_review: 'Weekly review', idle: 'Idle', break_over: 'Break over', custom: 'Custom' }
const dayText = (w: string) => { const s = w.split(',').filter(Boolean).join(','); return s === '1,2,3,4,5' ? 'every weekday' : s === '1,2,3,4,5,6,7' ? 'every day' : w.split(',').filter(Boolean).map(n => DAYS[+n - 1]).join(', ') || 'never' }
const describe = (r: any) => `${r.time_local ? `at ${r.time_local}` : r.interval_min ? `every ${r.interval_min} min` : ''} · ${dayText(r.weekdays)}`

function DayPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const set = new Set(value.split(',').filter(Boolean).map(Number))
  const tog = (n: number) => { set.has(n) ? set.delete(n) : set.add(n); onChange([...set].sort().join(',')) }
  return <div className="chips" role="group" aria-label="Days">{DAYS.map((d, i) => <button key={d} className={'chip' + (set.has(i + 1) ? ' on' : '')} aria-pressed={set.has(i + 1)} onClick={() => tog(i + 1)}>{d}</button>)}</div>
}

/** One setting: what it is, what it does, and the control. Everything is saved at once. */
const Row = ({ label, hint, children, wide }: { label: string; hint?: React.ReactNode; children: React.ReactNode; wide?: boolean }) => <div className={'set' + (wide ? ' wide' : '')}><div><b>{label}</b>{hint && <small>{hint}</small>}</div><div className="setc">{children}</div></div>
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="block sets"><h2>{title}</h2>{children}</section>
/** A time that is saved as soon as it is complete. */
function Hour({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => void }) { const [v, setV] = useState(value); useEffect(() => setV(value), [value]); return <TimeInput seconds={false} aria-label={label} value={v} onChange={x => { setV(x); const p = parseClock(x); if (p !== null && /^\d\d:\d\d$/.test(x)) onSave(x) }} /> }

export function Settings() {
  const toast = useToast()
  const [tab, setTab] = useState(() => { const t = sessionStorage.getItem('settings-tab') ?? 'general'; sessionStorage.removeItem('settings-tab'); return t })
  useEffect(() => { const h = () => { setTab('sync'); sessionStorage.removeItem('settings-tab') }; window.addEventListener('ts-sync-tab', h); return () => window.removeEventListener('ts-sync-tab', h) }, [])
  const [s, setS] = useState<Record<string, string>>({}); const [rem, setRem] = useState<any[]>([]); const [auto, setAuto] = useState(false)
  const [theme, setTheme] = useState<ThemePref>(getThemePref())
  const [sec, setSec] = useState({ hasPin: false, cur: '', next: '', next2: '', msg: '' })
  const [vs, setVs] = useState<VoiceStatus | null>(null); const [dl, setDl] = useState<{ name: string; pct: number } | null>(null)
  useEffect(() => { if (WEB) return; window.ts.voice.status().then(setVs); return window.ts.voice.onProgress(p => setDl({ name: p.name, pct: p.pct })) }, [])
  const [bk, setBk] = useState<{ dir: string; last: string | null } | null>(null)
  const refreshBk = () => window.ts.backupStatus().then(setBk)
  useEffect(() => { if (tab === 'data' && !WEB) refreshBk() }, [tab])
  const vErr = (e: any) => toast(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'bad' })
  const refreshSec = () => window.ts.lockState().then(x => setSec(p => ({ ...p, hasPin: x.hasPin })))
  useEffect(() => { call('getSettings').then(setS); call('listReminders').then(setRem); window.ts.getAutostart().then(setAuto); refreshSec() }, [])
  const put = (k: string, v: string) => { setS(p => ({ ...p, [k]: v })); call('setSetting', k, v) }
  const upd = (id: number, patch: any) => setRem(rem.map(r => r.id === id ? { ...r, ...patch } : r))
  const saveRem = (r: any) => call('saveReminder', r).then(setRem).catch(vErr)

  return (<><div className="pagehead"><h1>Settings</h1></div>
    <div className="tabs" role="tablist">{[['general', 'General'], ['reminders', 'Reminders'], ['voice', 'Voice'], ['security', 'Security'], ['data', 'Data and backup'], ['sync', 'Website'], ['account', 'Account']].filter(([k]) => WEB ? k !== 'voice' && k !== 'security' && k !== 'sync' : k !== 'account').map(([k, l]) =>
      <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

    {tab === 'general' && <><Group title="Your working day">
        <Row label="Hours per day" hint="Your target. Used for what is still to go, the week and the too-full warning."><input type="number" className="num" aria-label="Hours per day" step="0.5" min={1} max={16} value={s.target_hours_per_day ?? ''} onChange={e => put('target_hours_per_day', e.target.value)} /><span className="mute">hours</span></Row>
        <Row label="Workdays" hint="Other days have no target."><DayPicker value={s.workdays ?? '1,2,3,4,5'} onChange={v => put('workdays', v)} /></Row>
        <Row label="Hours on the calendar" hint="It grows by itself when you worked earlier or later. New plans start from the first hour."><Hour label="Calendar starts at" value={s.day_start || '09:00'} onSave={v => put('day_start', v)} /><span className="mute">to</span><Hour label="Calendar ends at" value={s.day_end || '18:00'} onSave={v => put('day_end', v)} /></Row>
        <Row label="Warn when a day is too full" hint="Adds up what is planned and due, and tells you when it does not fit. It never stops you."><Switch label="Warn when a day is too full" on={s.full_warning !== '0'} onChange={v => put('full_warning', v ? '1' : '0')} /></Row></Group>
      <Group title="Look"><Row label="Theme"><Chips value={theme} onChange={v => { setThemePref(v); setTheme(v) }} options={[{ v: 'system', label: WEB ? 'Follow this device' : 'Follow Windows' }, { v: 'light', label: 'Light' }, { v: 'dark', label: 'Dark' }]} /></Row></Group>
      {!WEB && <><Group title="On this PC"><Row label="Start with Windows" hint="Needed for reminders after a restart."><Switch label="Start with Windows" on={auto} onChange={async v => setAuto(await window.ts.setAutostart(v))} /></Row>
          <Row label="Ask when you were away" hint="After this many minutes without keyboard or mouse, you choose what that time was. Only while you are checked in. Calls and reading have no input, so raise it if it asks too often; 0 turns it off."><input type="number" className="num" aria-label="Minutes away before it asks" min={0} max={720} value={s.idle_detect_min ?? '10'} onChange={e => put('idle_detect_min', e.target.value)} /><span className="mute">minutes</span></Row></Group>
        <Group title="Shortcuts that work in every program">{([['hotkey_quick', 'Quick add', 'Control+Alt+L'], ['hotkey_timer', 'Start or stop the timer', 'Control+Alt+T'], ['hotkey_switch', 'Switch task', 'Control+Alt+S']] as const).map(([k, l, d]) => <Row key={k} label={l}><input className="keys" aria-label={l} value={s[k] ?? d} onChange={e => put(k, e.target.value)} /></Row>)}
          <div className="set"><small className="mute">Written like Control+Alt+L, Control+Shift+T or F9.</small><button className="btn" onClick={async () => { const r = await window.ts.applyHotkeys(); toast(r.quick && r.timer && r.switch ? 'Shortcuts applied' : `Not accepted by Windows (already used or invalid): ${[!r.quick && 'quick add', !r.timer && 'timer', !r.switch && 'switch task'].filter(Boolean).join(', ')}`, { kind: r.quick && r.timer && r.switch ? 'ok' : 'bad' }) }}>Apply shortcuts</button></div></Group></>}</>}

    {tab === 'reminders' && WEB && <WebNotify />}
    {tab === 'reminders' && !WEB && <div className="card row"><button className="btn" onClick={async () => { const r = await window.ts.testNotification(); toast(r.ok ? 'Test notification sent. Did it appear?' : 'Notification problem: ' + r.error, { kind: r.ok ? 'ok' : 'bad' }) }}>Send test notification</button>
      <span className="mute small">Windows only shows reminders for the installed app (it needs its Start-menu shortcut). Use this to check.</span></div>}
    {tab === 'reminders' && <Group title="Remind me">{rem.map(r => { const now = (patch: any) => { upd(r.id, patch); saveRem({ ...r, ...patch }) }
      return <div className={'remrow' + (r.is_enabled ? '' : ' offr')} key={r.id}><Switch label={`${KINDS[r.kind] ?? r.kind}`} on={!!r.is_enabled} onChange={v => now({ is_enabled: v ? 1 : 0 })} /><div className="grow"><b>{KINDS[r.kind] ?? r.kind}</b> <span className="mute small">{describe(r)}</span>
        {!!r.is_enabled && <div className="remed"><label className="grow">Message<input value={r.label ?? ''} onChange={e => upd(r.id, { label: e.target.value })} onBlur={() => saveRem(r)} /></label>
          {r.time_local !== null && <div className="fld"><span aria-hidden="true">Time</span><Hour label={`${KINDS[r.kind] ?? r.kind}: time`} value={r.time_local} onSave={v => v !== r.time_local && now({ time_local: v })} /></div>}
          {r.interval_min !== null && <label>Every (minutes)<input type="number" className="num" min={5} value={r.interval_min} onChange={e => upd(r.id, { interval_min: +e.target.value })} onBlur={() => saveRem(r)} /></label>}
          <div className="fld"><span aria-hidden="true">Days</span><DayPicker value={r.weekdays} onChange={v => now({ weekdays: v })} /></div></div>}</div></div> })}</Group>}

    {tab === 'voice' && <div className="card">
      <p style={{ marginTop: 0 }}>Click the <Icon name="mic" size={14} /> next to a title or details field (or press <kbd>Ctrl</kbd>+<kbd>M</kbd>) and speak.
        Speech is turned into text <b>on this PC</b> by a Whisper model. The audio is never saved and never sent anywhere; only the text is kept.</p>
      <p className="mute small">Downloading a model is the only time this feature uses the internet (one request to huggingface.co, started by the button below). After that it works fully offline.
        Say a duration and a project in the sentence (“Code review for Tracker, 45 minutes”) and the form fills them in.</p>
      {vs?.models.map(m => { const on = vs.selected === m.name && m.installed; const busyDl = dl?.name === m.name && dl.pct < 100 && vs.busy !== null || (dl?.name === m.name && dl.pct > 0 && dl.pct < 100)
        return <div className="row" key={m.name} style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
          <div style={{ minWidth: 220 }}><b>{(m.name.startsWith('base') ? 'Base' : 'Tiny') + (m.multi ? ' (any language)' : ' (English)')}</b> <span className="mute small">· {m.mb} MB · {m.note}</span></div>
          {m.installed ? <>
            {on ? <span className="pill ok">In use</span> : <button className="btn" onClick={() => call('setSetting', 'voice_model', m.name).then(() => window.ts.voice.status().then(setVs))}>Use this one</button>}
            <button className="btn ghost" onClick={() => window.ts.voice.remove(m.name).then(x => { setVs(x); toast('Model removed') }).catch(vErr)}>Remove</button></>
            : busyDl ? <span role="status" className="row"><span className="bar" style={{ width: 160 }}><i style={{ width: dl!.pct + '%' }} /></span> Downloading… {dl!.pct}%</span>
            : <button className="btn pri" onClick={() => { setDl({ name: m.name, pct: 0 }); window.ts.voice.install(m.name).then(x => { setVs(x); setDl(null); toast(`${m.name} ready. Try the mic on Today.`, { kind: 'ok' }) }).catch(e => { setDl(null); vErr(e) }) }}>Download ({m.mb} MB)</button>}
        </div>})}
      {vs?.models.find(m => m.name === vs.selected)?.multi && <label style={{ marginTop: 10, maxWidth: 360 }}>Language you speak
        <select value={s.voice_lang ?? ''} onChange={e => put('voice_lang', e.target.value)}><option value="">Detect automatically (unreliable for Indian languages: pick yours)</option>
          {['english', 'tamil', 'hindi', 'telugu', 'malayalam', 'kannada', 'marathi', 'bengali', 'urdu', 'spanish', 'french', 'german', 'portuguese', 'arabic', 'chinese', 'japanese'].map(l => <option key={l} value={l}>{l[0].toUpperCase() + l.slice(1)}</option>)}</select></label>}
      {vs?.models.find(m => m.name === vs.selected)?.multi && <p className="mute small" style={{ maxWidth: 560 }}>Measured on real speech: English is accurate with every model. Tamil and Hindi are only usable with the <b>Small</b> model (249 MB, slower); the Tiny and Base any-language models mostly fail on them.</p>}
      <label style={{ marginTop: 14 }}>Words it gets wrong (one per line, <code>heard = write this</code>)
        <textarea rows={4} value={s.voice_vocab ?? ''} onChange={e => put('voice_vocab', e.target.value)} placeholder={'forever green = EverGreen\nazure dev ops = Azure DevOps'} /></label>
      <p className="mute small" style={{ marginBottom: 0 }}>Needs microphone access: Windows Settings → Privacy &amp; security → Microphone → “Let desktop apps access your microphone”.</p></div>}

    {tab === 'security' && <div className="card">
      <p className="mute" style={{ marginTop: 0 }}>{sec.hasPin ? 'PIN lock is ON: the app locks at start, when Windows locks, and after being hidden in the tray.' : 'No PIN set.'} It stops other people using the app on this PC. The database file itself is not encrypted (use BitLocker for that).</p>
      <div className="row">
        {sec.hasPin && <input type="password" aria-label="Current PIN" placeholder="Current PIN" value={sec.cur} onChange={e => setSec({ ...sec, cur: e.target.value })} />}
        <input type="password" aria-label="New PIN" placeholder={sec.hasPin ? 'New PIN' : 'Choose PIN (4+ characters)'} value={sec.next} onChange={e => setSec({ ...sec, next: e.target.value })} />
        <input type="password" aria-label="Repeat PIN" placeholder="Repeat PIN" value={sec.next2} onChange={e => setSec({ ...sec, next2: e.target.value })} />
        <button className="btn pri" onClick={async () => {
          if (sec.next !== sec.next2) return setSec({ ...sec, msg: 'PINs do not match' })
          const r = await window.ts.setPin(sec.next, sec.cur || undefined)
          setSec({ hasPin: r.ok || sec.hasPin, cur: '', next: '', next2: '', msg: r.ok ? '' : r.error ?? 'Failed' }); if (r.ok) toast('PIN saved', { kind: 'ok' })
        }}>{sec.hasPin ? 'Change PIN' : 'Set PIN'}</button>
        {sec.hasPin && <button className="btn bad" onClick={async () => { const r = await window.ts.removePin(sec.cur); setSec({ hasPin: !r.ok, cur: '', next: '', next2: '', msg: r.ok ? '' : r.error ?? 'Failed' }); if (r.ok) toast('PIN removed') }}>Remove PIN</button>}
        {sec.hasPin && <button className="btn" onClick={() => window.ts.lockNow()}><Icon name="lock" /> Lock now</button>}
        {sec.msg && <span style={{ color: 'var(--bad)' }}>{sec.msg}</span>}</div>
      <label style={{ marginTop: 14, maxWidth: 360 }}>Auto-lock after hidden in tray (minutes, 0 = immediately)
        <input type="number" min={0} value={s.lock_after_min ?? '5'} onChange={e => { setS({ ...s, lock_after_min: e.target.value }); window.ts.setLockAfter(+e.target.value) }} /></label></div>}

    {tab === 'sync' && !WEB && <SyncSettings />}
    {tab === 'data' && WEB && <WebData />}
    {tab === 'account' && WEB && <WebAccount />}
    {tab === 'data' && !WEB && <div className="card">
      <label style={{ maxWidth: 520 }}>Backup folder (blank = TimesheetsBackups in your user folder; avoid OneDrive and other synced folders)<input value={s.backup_dir ?? ''} onChange={e => put('backup_dir', e.target.value)} onBlur={refreshBk} /></label>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn pri" onClick={() => window.ts.backupNow().then(p => { toast('Backup saved: ' + p, { kind: 'ok' }); refreshBk() }).catch(vErr)}>Back up now</button>
        <button className="btn" onClick={() => window.ts.restoreBackup().then(p => { if (p) { toast('Backup restored. Your previous data was saved as ' + p, { kind: 'ok' }); call('getSettings').then(setS); call('listReminders').then(setRem); refreshSec(); refreshBk() } }).catch(vErr)}>Restore a backup…</button>
        <button className="btn" onClick={async () => toast(`Imported ${await window.ts.importCsv()} rows from the old log.csv`, { kind: 'ok' })}>Import old log.csv</button>
        <span className="mute small">Backs up by itself every hour while the app is open (one file per day, last 14 days kept).{bk && <> Last backup: <b>{bk.last ? new Date(bk.last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hour12: false }) : 'none yet'}</b> in {bk.dir}</>}</span></div></div>}
  </>)
}
