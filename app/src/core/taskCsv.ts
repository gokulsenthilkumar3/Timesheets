import { localDate } from './time'

/** Reading a task list exported from Zoho ToDo (or any other app) as CSV. Pure text work: the page shows a preview before anything is stored. */
export const FIELDS = { title: 'Task', notes: 'Notes', status: 'Status', priority: 'Priority', due_date: 'Due date', project: 'Project', category: 'Category', tags: 'Tags', assignee: 'Who does it', created_by: 'Who asked', parent: 'Parent task (makes it a subtask)' } as const
export type Field = keyof typeof FIELDS
export type Mapping = Partial<Record<Field, number>>
export type DateOrder = 'dmy' | 'mdy'
export interface ImportTask { title: string; notes?: string; status?: string; priority?: number; due_date?: string; due_time?: string; project?: string; category?: string; tags: string[]; assignee?: string; created_by?: string; subtasks: { title: string; is_done: boolean }[] }

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, ''); const head = t.split(/\r?\n/, 1)[0] ?? ''
  const sep = [',', ';', '\t'].map(s => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"' && !cell.trim()) { q = true; cell = '' }
    else if (c === sep) { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell.trim()); cell = ''; if (row.some(Boolean)) rows.push(row); row = [] }
    else cell += c
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row)
  return rows
}

const HINTS: [Field, RegExp][] = [['parent', /parent/], ['title', /^(task ?name|task ?title|title|task|name|subject|summary|content)$/], ['notes', /desc|note|detail/], ['status', /status|^state$/], ['priority', /priority/], ['due_date', /due|deadline|end ?date/],
  ['project', /project|group/], ['category', /categor|section|list/], ['tags', /tag|label/], ['assignee', /assign(?!ed ?by)|owner|responsible/], ['created_by', /created ?by|creator|assigned ?by|added ?by|requester/]]
export function guessMapping(header: string[]): Mapping {
  const m: Mapping = {}; const used = new Set<number>(); const h = header.map(x => x.toLowerCase().replace(/[_-]+/g, ' ').trim())
  for (const [f, re] of HINTS) { const i = h.findIndex((x, n) => !used.has(n) && re.test(x)); if (i >= 0) { m[f] = i; used.add(i) } }
  return m
}

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** 28/12/2026 or 12/28/2026? null = the file does not tell. */
export function guessOrder(dates: string[]): DateOrder | null {
  for (const d of dates) { const m = d.match(/^\s*(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/); if (m && +m[1] > 12) return 'dmy'; if (m && +m[2] > 12) return 'mdy' }
  return null
}
export function readDate(text: string, order: DateOrder): { date: string; time?: string } | null {
  let y: number, m: number, d: number; let x = text.match(/(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/)
  if (x) [y, m, d] = [+x[1], +x[2], +x[3]]
  else if ((x = text.match(/(\d{1,2})[ -]([a-z]{3})[a-z]*[ ,-]+(\d{4})/i))) [d, m, y] = [+x[1], MON.indexOf(x[2].toLowerCase()) + 1, +x[3]]
  else if ((x = text.match(/([a-z]{3})[a-z]* (\d{1,2}),? +(\d{4})/i))) [m, d, y] = [MON.indexOf(x[1].toLowerCase()) + 1, +x[2], +x[3]]
  else if ((x = text.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/))) { [d, m] = order === 'dmy' ? [+x[1], +x[2]] : [+x[2], +x[1]]; y = +x[3] + (x[3].length === 2 ? 2000 : 0) }
  else return null
  const r = new Date(y, m - 1, d); if (r.getMonth() !== m - 1 || r.getDate() !== d) return null
  const t = text.slice(x.index! + x[0].length).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i); let time: string | undefined
  if (t) { const h = t[3] ? (+t[1] % 12) + (/pm/i.test(t[3]) ? 12 : 0) : +t[1]; if (h < 24 && +t[2] < 60 && (h || +t[2])) time = `${String(h).padStart(2, '0')}:${t[2]}` }      // 00:00 = no time given
  return { date: localDate(r), time }
}
const PRIO: [RegExp, number][] = [[/high|urgent|critical|^p?1$/i, 3], [/med|normal|^p?2$/i, 2], [/low|^p?3$/i, 1]]
export const isDoneName = (s: string) => /^(done|completed?|closed|finished|resolved)$/i.test(s.trim())

/** Rows -> tasks. `me` = the user's own name in the file. */
export function toTasks(rows: string[][], map: Mapping, order: DateOrder, me = ''): { tasks: ImportTask[]; badDates: number } {
  const out: ImportTask[] = []; const byTitle = new Map<string, ImportTask>(); const kids: [string, ImportTask][] = []; let badDates = 0
  const who = (s?: string) => (s && s.toLowerCase() !== me.toLowerCase() && !/^(me|unassigned|none|-)$/i.test(s) ? s.slice(0, 80) : undefined)
  for (const r of rows) {
    const g = (f: Field) => (map[f] === undefined ? undefined : r[map[f]!] || undefined); const title = g('title'); if (!title) continue
    const dt = g('due_date'), due = dt ? readDate(dt, order) : null; if (dt && !due && /\d/.test(dt)) badDates++
    const t: ImportTask = { title: title.slice(0, 500), notes: g('notes')?.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '').slice(0, 20000), status: g('status'), priority: PRIO.find(([re]) => re.test(g('priority') ?? ''))?.[1], due_date: due?.date, due_time: due?.time,
      project: g('project'), category: g('category'), tags: (g('tags') ?? '').split(/[,;|]/).map(x => x.trim()).filter(Boolean), assignee: who(g('assignee')), created_by: who(g('created_by')), subtasks: [] }
    const p = g('parent'); if (p) kids.push([p.toLowerCase(), t]); else { out.push(t); if (!byTitle.has(title.toLowerCase())) byTitle.set(title.toLowerCase(), t) }
  }
  for (const [p, t] of kids) { const x = byTitle.get(p); if (x) x.subtasks.push({ title: t.title, is_done: isDoneName(t.status ?? '') }); else out.push(t) }
  return { tasks: out, badDates }
}
