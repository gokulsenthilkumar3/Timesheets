import { useContext, useEffect, useRef, useState } from 'react'
import { durToInput, fmtDur, parseDurationSec } from '../../core/time'
import { call, clock, fmtDate, useData } from './hooks'
import { ColorInput, Combo, DateInput, Field, LengthInput, Switch, TagInput } from './pickers'
import { DirtyCtx, Icon, Modal, TimeInput, TOUCH, useToast } from './ui'

export const PRIORITIES: [number, string, string][] = [[3, 'High', 'var(--bad)'], [2, 'Medium', 'var(--warn)'], [1, 'Low', 'var(--mute)'], [0, 'No priority', 'var(--mute)']]
export const errText = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
export interface Status { id: number; name: string; color: string; kind: 'todo' | 'doing' | 'done' }
type Sub = { key: number; title: string; is_done: boolean }
let subKey = 0

/** Create or edit one task. `initial` holds the values a new task starts with (from the view or column it was added in). */
export function TaskForm({ id, initial = {}, statuses, people, onDone, onLog }: { id?: number; initial?: any; statuses: Status[]; people: string[]; onDone: () => void; onLog?: (t: any) => void }) {
  const toast = useToast(); const [lists] = useData<any>('lists'); const [t, setT] = useState<any>(id ? null : initial)
  useEffect(() => { if (id) call('getTask', id).then(setT).catch((e: any) => { toast(errText(e), { kind: 'bad' }); onDone() }) }, [id])
  return t && lists ? <Form t={t} lists={lists} statuses={statuses} people={people} onDone={onDone} onLog={onLog} /> : <p className="mute">Loading…</p>
}

function Form({ t, lists, statuses, people, onDone, onLog }: { t: any; lists: any; statuses: Status[]; people: string[]; onDone: () => void; onLog?: (t: any) => void }) {
  const toast = useToast(); const first = useRef<HTMLInputElement>(null)
  const [f, setF] = useState({ title: t.title ?? '', notes: t.notes ?? '', status_id: t.status_id ?? statuses[0].id, priority: t.priority ?? 0, due_date: t.due_date ?? '', due_time: t.due_time ?? '', repeats: t.repeats ?? '',
    estimate: durToInput((t.estimate_min ?? 0) * 60), project: t.project ?? '', category: t.category ?? '', external_ref: t.external_ref ?? '', assignee: t.assignee ?? '', created_by: t.created_by ?? '', is_personal: !!t.is_personal, my_day: !!t.my_day, tags: (t.tags ?? []).join(', ') })
  const who = [{ name: 'Me' }, ...people.map(name => ({ name }))], me = (v: string) => (/^me$/i.test(v.trim()) ? '' : v); const [files, setFiles] = useState<File[]>([]); const [note, setNote] = useState('')      // for a new task: kept here until it is saved
  const [subs, setSubs] = useState<Sub[]>(() => (t.subtasks ?? []).map((s: any) => ({ key: ++subKey, title: s.title, is_done: !!s.is_done }))); const [sub, setSub] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: any) => { setErr(''); setF(p => ({ ...p, [k]: v })) }; const input = (k: keyof typeof f) => ({ value: f[k] as string, onChange: (e: any) => set(k, e.target.value) })
  useEffect(() => { if (!TOUCH) first.current?.focus() }, [])
  const setDirty = useContext(DirtyCtx); const snap = JSON.stringify([{ ...f, tags: f.tags.split(',').map((x: string) => x.trim()).filter(Boolean) }, subs, sub, note, files.length]); const base = useRef(snap); const [typing, setTyping] = useState(false); useEffect(() => { setDirty(typing || snap !== base.current) }, [snap, typing])
  const addSub = () => { if (sub.trim()) { setSubs(s => [...s, { key: ++subKey, title: sub.trim(), is_done: false }]); setSub('') } }
  async function save() {
    if (busy) return; setErr('')
    if (!f.title.trim()) { setErr('A task needs a title.'); first.current?.focus(); return }
    const est = f.estimate.trim() ? parseDurationSec(f.estimate) : 0; if (Number.isNaN(est)) return setErr('Estimate: try 30m, 2h or 1h30.')
    const all = sub.trim() ? [...subs, { key: 0, title: sub.trim(), is_done: false }] : subs; const { estimate, tags, my_day, ...rest } = f
    setBusy(true)
    try {
      const made = await call('saveTask', { ...rest, assignee: me(f.assignee), created_by: me(f.created_by), id: t.id, estimate_min: Math.round(est / 60) || null, repeats: f.repeats || null, tags: tags.split(',').map((x: string) => x.trim()).filter(Boolean), subtasks: all.map(({ title, is_done }) => ({ title, is_done })), ...(my_day !== !!t.my_day ? { my_day } : {}) })
      let lost = ''; if (!t.id) try { for (const x of files) { lost = x.name; await call('addTaskFile', made.id, x.name, await toBase64(x)) } lost = 'the comment'; if (note.trim()) await call('saveComment', made.id, note); lost = '' } catch (e) { toast(`The task is saved, but ${lost} could not be added: ${errText(e)}`, { kind: 'bad' }) }
      if (!lost) toast(t.id ? 'Task saved' : 'Task added', { kind: 'ok' }); onDone()
    } catch (e) { setErr(errText(e)); setBusy(false) }
  }
  const del = () => call('deleteTask', t.id).then(() => { toast('Task deleted', { undo: () => call('restoreTask', t.id) }); onDone() }).catch(e => setErr(errText(e)))
  const spent = (t.time ?? []).reduce((s: number, x: any) => s + x.seconds, 0);
  return <form onSubmit={e => { e.preventDefault(); save() }} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save() } }}>
    <div className="grid">
      <label className="full">Task<input ref={first} {...input('title')} placeholder="What needs to be done?" /></label>
      <label>Status<select value={f.status_id} onChange={e => set('status_id', +e.target.value)}>{statuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Priority<select value={f.priority} onChange={e => set('priority', +e.target.value)}>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <Field label="Due date"><DateInput future clear label="Due date" value={f.due_date} onChange={v => set('due_date', v)} /></Field>
      <label>Due time (alerts you)<TimeInput seconds={false} value={f.due_time} onChange={v => set('due_time', v)} disabled={!f.due_date} aria-label="Due time, 24-hour" /></label>
      <label>Repeats<select {...input('repeats')}><option value="">Never</option><option value="daily">Every day</option><option value="weekdays">Monday to Friday</option><option value="weekly">Every week</option><option value="monthly">Every month</option><option value="yearly">Every year</option></select></label>
      <Field label="Estimate"><LengthInput label="Estimate" value={f.estimate} onChange={v => set('estimate', v)} /></Field>
      <Field label="Project"><Combo dot label="Project" value={f.project} onChange={v => set('project', v)} options={lists.projects} placeholder="No project" /></Field>
      <Field label="Category"><Combo dot label="Category" value={f.category} onChange={v => set('category', v)} options={lists.categories} placeholder="No category" /></Field>
      <label>Ticket / ref<input {...input('external_ref')} placeholder="AB#1234" /></label>
      <Field label="Who does it?"><Combo label="Who does it?" value={f.assignee} onChange={v => set('assignee', v)} options={who} placeholder="Me" /></Field>
      <Field label="Who asked for it?"><Combo label="Who asked for it?" value={f.created_by} onChange={v => set('created_by', v)} options={who} placeholder="Me" /></Field>
      <Field label="Tags"><TagInput value={f.tags} onChange={v => set('tags', v)} options={lists.tags.map((x: any) => x.name)} /></Field>
      <label className="full">Notes<textarea rows={3} {...input('notes')} /></label>
    </div>
    <fieldset className="subs"><legend>Subtasks{subs.length > 0 && ` (${subs.filter(s => s.is_done).length}/${subs.length})`}</legend>
      {subs.map(s => <div className="subrow" key={s.key}><input type="checkbox" aria-label={`Done: ${s.title}`} checked={s.is_done} onChange={e => setSubs(x => x.map(y => (y.key === s.key ? { ...y, is_done: e.target.checked } : y)))} />
        <input aria-label="Subtask" className={s.is_done ? 'struck' : ''} value={s.title} onChange={e => setSubs(x => x.map(y => (y.key === s.key ? { ...y, title: e.target.value } : y)))} />
        <button type="button" className="iconbtn danger" aria-label={`Remove ${s.title}`} onClick={() => setSubs(x => x.filter(y => y.key !== s.key))}><Icon name="x" size={14} /></button></div>)}
      <div className="subrow add"><Icon name="plus" /><input aria-label="Add a subtask" placeholder="Add a subtask and press Enter" value={sub} onChange={e => setSub(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.ctrlKey && sub.trim()) { e.preventDefault(); addSub() } }} /></div></fieldset>
    {t.id ? <TaskExtras id={t.id} onTyping={setTyping} /> : <NewExtras files={files} setFiles={setFiles} note={note} setNote={setNote} />}
    <div className="opts2"><div><Icon name="sun" size={17} /><span><b>My day</b><small>Shows it on Today from now on, whatever its due date. It starts no timer.</small></span><Switch label="My day" on={f.my_day} onChange={v => set('my_day', v)} /></div>
      <div><Icon name="lock" size={17} /><span><b>Personal</b><small>Not work: no timer, and never in your hours or reports.</small></span><Switch label="Personal" on={f.is_personal} onChange={v => set('is_personal', v)} /></div></div>
    {t.id && !f.is_personal && <p className="mute small">{spent ? <><b>{fmtDur(spent)}</b> logged{t.estimate_min ? ` of ${fmtDur(t.estimate_min * 60)} estimated` : ''}: {t.time.slice(0, 5).map((x: any) => `${fmtDate(x.local_date)} ${fmtDur(x.seconds)}`).join(' · ')}{t.time.length > 5 && ' …'}</> : 'No time logged on this task yet.'}</p>}
    {err && <div role="alert" className="ferr">{err}</div>}
    <div className="row" style={{ marginTop: 12 }}><button className="btn pri" disabled={busy}>{t.id ? 'Save' : 'Add task'}</button>
      {t.id && onLog && !f.is_personal && <button type="button" className="btn" onClick={() => onLog(t)}><Icon name="clock" /> Log time</button>}
      {t.id && <button type="button" className="btn bad right" onClick={del}><Icon name="trash" /> Delete</button>}</div>
  </form>
}

const kb = (n: number) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`)
const when = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} ${clock(iso)}` }
const toBase64 = (f: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(new Error('The file could not be read')); r.readAsDataURL(f) })

/** The same for a task that is not saved yet: files and one comment wait here and are stored right after it. */
function NewExtras({ files, setFiles, note, setNote }: { files: File[]; setFiles: (f: File[]) => void; note: string; setNote: (v: string) => void }) {
  const toast = useToast(); const pick = useRef<HTMLInputElement>(null); const [over, setOver] = useState(false)
  const add = (l: File[]) => { const big = l.find(f => f.size > 5e6); if (big) toast(`${big.name} is larger than 5 MB`, { kind: 'bad' }); setFiles([...files, ...l.filter(f => f.size <= 5e6)]) }
  return <><fieldset className={'subs' + (over ? ' over' : '')} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}><legend>Files{files.length > 0 && ` (${files.length})`}</legend>
    {files.map((f, i) => <div className="frow" key={i}><Icon name="file" size={14} /><span>{f.name}</span><span className="mute small">{kb(f.size)}</span><button type="button" className="iconbtn danger" aria-label={`Remove file ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}><Icon name="x" size={14} /></button></div>)}
    <input ref={pick} type="file" multiple hidden aria-label="Choose files" onChange={e => { const l = [...(e.target.files ?? [])]; e.target.value = ''; add(l) }} />
    <div className="row"><button type="button" className="btn" onClick={() => pick.current?.click()}><Icon name="plus" /> Add files</button><span className="mute small">or drop them here, up to 5 MB each</span></div></fieldset>
    <fieldset className="subs"><legend>Comment</legend><textarea className="wide" aria-label="Write a comment" rows={2} placeholder="Write a comment" value={note} onChange={e => setNote(e.target.value)} /></fieldset></>
}
/** Comments and files of a saved task. They are stored at once, not with the Save button. */
export function TaskExtras({ id, onTyping }: { id: number; onTyping: (typing: boolean) => void }) {
  const [x, reload] = useData<{ comments: any[]; files: any[] }>('listTaskExtras', id); const toast = useToast(); const [msg, setMsg] = useState(''); const [edit, setEdit] = useState<{ id: number; body: string } | null>(null); const [busy, setBusy] = useState(false); const [over, setOver] = useState(false); const pick = useRef<HTMLInputElement>(null)
  const typed = !!msg.trim() || !!edit; useEffect(() => { onTyping(typed) }, [typed])
  const bad = (e: any) => toast(errText(e), { kind: 'bad' })
  const add = async (files: Iterable<File>) => { setBusy(true); try { for (const f of files) { if (f.size > 5e6) throw new Error(`${f.name} is larger than 5 MB`); await call('addTaskFile', id, f.name, await toBase64(f)) } } catch (e) { bad(e) } finally { setBusy(false); reload() } }
  const open = async (f: any) => { try { const r = await call('getTaskFile', f.id); const bin = Uint8Array.from(atob(r.data), c => c.charCodeAt(0)); const u = URL.createObjectURL(new Blob([bin], { type: 'application/octet-stream' })); const a = document.createElement('a'); a.href = u; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60_000) } catch (e) { bad(e) } }
  const send = () => { if (msg.trim()) call('saveComment', id, msg).then(() => { setMsg(''); reload() }).catch(bad) }
  if (!x) return null
  return <><fieldset className={'subs' + (over ? ' over' : '')} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) add([...e.dataTransfer.files]) }}><legend>Files{x.files.length > 0 && ` (${x.files.length})`}</legend>
    {x.files.map(f => <div className="frow" key={f.id}><Icon name="file" size={14} /><button type="button" className="link" onClick={() => open(f)}><span className="sr">Download </span>{f.name}</button><span className="mute small">{kb(f.size)}</span><button type="button" className="iconbtn danger" aria-label={`Remove file ${f.name}`} onClick={() => { if (confirm(`Remove ${f.name}? This cannot be undone.`)) call('deleteTaskFile', f.id).then(reload).catch(bad) }}><Icon name="x" size={14} /></button></div>)}
    <input ref={pick} type="file" multiple hidden aria-label="Choose files" onChange={e => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) add(l) }} />
    <div className="row"><button type="button" className="btn" disabled={busy} onClick={() => pick.current?.click()}><Icon name="plus" /> {busy ? 'Adding…' : 'Add files'}</button><span className="mute small">or drop them here, up to 5 MB each</span></div></fieldset>
    <fieldset className="subs"><legend>Comments{x.comments.length > 0 && ` (${x.comments.length})`}</legend>
      {x.comments.map(c => <div className="crow" key={c.id}><div className="mute small row"><span>{when(c.created_at)}{c.edited_at && ' · edited'}</span><span className="right"><button type="button" className="iconbtn" aria-label="Edit comment" onClick={() => setEdit({ id: c.id, body: c.body })}><Icon name="edit" size={13} /></button><button type="button" className="iconbtn danger" aria-label="Delete comment" onClick={() => call('deleteComment', c.id).then(() => { toast('Comment deleted', { undo: () => call('saveComment', id, c.body).then(reload) }); reload() }).catch(bad)}><Icon name="trash" size={13} /></button></span></div>
        {edit?.id === c.id ? <div className="cedit"><textarea aria-label="Edit comment text" rows={2} autoFocus value={edit!.body} onChange={e => setEdit({ id: c.id, body: e.target.value })} /><button type="button" className="btn" onClick={() => call('saveComment', id, edit!.body, c.id).then(() => { setEdit(null); reload() }).catch(bad)}>Save</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div> : <div className="ctext">{c.body}</div>}</div>)}
      <div className="cedit"><textarea aria-label="Write a comment" rows={2} placeholder="Write a comment" value={msg} onChange={e => setMsg(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send() } }} /><button type="button" className="btn" disabled={!msg.trim()} onClick={send}>Comment</button></div></fieldset></>
}

const COLORS = ['#94a3b8', '#5aa2ff', '#f5b84b', '#3ecf8e', '#ff7a90', '#b48cff', '#4fd1c5', '#ff9f5a']
/** Rename, add, remove and reorder the board's columns. */
export function StatusEditor({ statuses, onClose }: { statuses: Status[]; onClose: () => void }) {
  const [l, setL] = useState(() => statuses.map(s => ({ ...s, key: s.id as number, isNew: false }))); const [err, setErr] = useState('')
  const up = (k: number, p: Partial<Status>) => setL(x => x.map(s => (s.key === k ? { ...s, ...p } : s)))
  const mv = (i: number, d: number) => setL(x => { const y = [...x]; [y[i], y[i + d]] = [y[i + d], y[i]]; return y })
  const save = () => call('saveTaskStatuses', l.map(({ id, isNew, name, color, kind }) => ({ id: isNew ? undefined : id, name, color, kind }))).then(onClose).catch(e => setErr(errText(e)))
  return <Modal title="Board columns" onClose={onClose} width={560}>
    {l.map((s, i) => <div className="strow" key={s.key}>
      <ColorInput label={`Colour of ${s.name || 'the new column'}`} value={s.color} onChange={color => up(s.key, { color })} /><input aria-label="Column name" value={s.name} onChange={e => up(s.key, { name: e.target.value })} />
      <select aria-label={`Meaning of ${s.name}`} value={s.kind} onChange={e => up(s.key, { kind: e.target.value as Status['kind'] })}><option value="todo">Not started / waiting</option><option value="doing">Being worked on</option><option value="done">Finished</option></select>
      <span className="row stbtn"><button className="iconbtn" aria-label={`Move ${s.name} left`} disabled={!i} onClick={() => mv(i, -1)}><Icon name="chevL" /></button><button className="iconbtn" aria-label={`Move ${s.name} right`} disabled={i === l.length - 1} onClick={() => mv(i, 1)}><Icon name="chevR" /></button>
        <button className="iconbtn danger" aria-label={`Remove ${s.name}`} onClick={() => setL(x => x.filter(y => y.key !== s.key))}><Icon name="trash" /></button></span></div>)}
    <button className="btn" onClick={() => setL(x => { const i = x.findIndex(s => s.kind === 'done'), at = i < 0 ? x.length : i; return [...x.slice(0, at), { id: 0, key: -Date.now(), isNew: true, name: '', color: COLORS[x.length % COLORS.length], kind: 'todo' as const }, ...x.slice(at)] })}><Icon name="plus" /> Add column</button>
    <p className="mute small">Tasks in a column you remove move to another column with the same meaning. Starting a timer moves a task to the first “being worked on” column.</p>
    {err && <div role="alert" className="ferr">{err}</div>}<button className="btn pri" onClick={save}>Save columns</button></Modal>
}
