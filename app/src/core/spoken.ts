/**
 * Turns a dictated sentence into form fields: strips a spoken duration ("for 45 minutes", "an hour and a half"),
 * matches a known project name, and splits a long note into title + details. Pure, so it is unit-tested.
 */
const ONES: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const W = Object.keys(ONES).join('|'), T = Object.keys(TENS).join('|')
const NUM = `(?:\\d+(?:\\.\\d+)?|(?:${T})(?:[\\s-](?:one|two|three|four|five|six|seven|eight|nine))?|${W})`
const HALF = `(?:and\\s+(?:a\\s+)?half|and\\s+a\\s+half|and\\s+half)`

function num(s: string): number {
  s = s.toLowerCase().trim()
  if (/^\d/.test(s)) return parseFloat(s)
  const [a, b] = s.split(/[\s-]+/)
  if (a in TENS) return TENS[a] + (b ? ONES[b] ?? 0 : 0)
  return ONES[a] ?? NaN
}

interface Hit { minutes: number; start: number; end: number }
/** Finds the LAST spoken duration in the text (dictated notes put it at the end). */
export function findDuration(text: string): Hit | null {
  const pats: Array<[RegExp, (m: RegExpExecArray) => number]> = [
    [new RegExp(`\\b(${NUM})\\s+hours?\\s+(?:and\\s+)?(${NUM})\\s+(?:minutes?|mins?)\\b`, 'gi'), m => num(m[1]) * 60 + num(m[2])],
    [new RegExp(`\\b(${NUM})\\s+hours?\\s+${HALF}\\b`, 'gi'), m => num(m[1]) * 60 + 30],
    [new RegExp(`\\b(${NUM})\\s+${HALF}\\s+hours?\\b`, 'gi'), m => num(m[1]) * 60 + 30],
    [/\bhalf\s+(?:an?\s+)?hour\b/gi, () => 30],
    [new RegExp(`\\b(${NUM})\\s+hours?\\b`, 'gi'), m => num(m[1]) * 60],
    [new RegExp(`\\b(${NUM})\\s+(?:minutes?|mins?)\\b`, 'gi'), m => num(m[1])]
  ]
  const hits: Hit[] = []
  for (const [re, f] of pats) {
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const minutes = Math.round(f(m)); if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) continue
      hits.push({ minutes, start: m.index, end: m.index + m[0].length })
    }
  }
  // a match wholly inside a bigger one is a fragment of it ("30 minutes" inside "1 hour and 30 minutes")
  const whole = hits.filter(h => !hits.some(o => o !== h && o.start <= h.start && o.end >= h.end && (o.end - o.start) > (h.end - h.start)))
  return whole.sort((x, y) => y.start - x.start)[0] ?? null
}

/** Longest known name that appears as whole words in the text (case-insensitive). */
export function findName(text: string, names: string[]): string | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  let best: string | null = null
  for (const n of names) {
    const k = n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (k.length >= 2 && t.includes(` ${k} `) && (!best || k.length > best.length)) best = n
  }
  return best
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const tidy = (s: string, dot = false) => cap(s.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(dot ? /^[\s,;:.\-–]+|[\s,;:\-–]+$/g : /^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, '').trim())

export interface Spoken { title: string; details?: string; minutes?: number; project?: string }

export function interpretSpoken(raw: string, projects: string[] = []): Spoken {
  let text = raw.replace(/\s+/g, ' ').trim()
  const hit = findDuration(text); let minutes: number | undefined
  if (hit) {
    minutes = hit.minutes
    const before = text.slice(0, hit.start), after = text.slice(hit.end)
    const lead = /\b(?:for|took|about|around|roughly|approximately|of)\s*$/i.exec(before)
    const atEnd = /^[\s.,;!?]*$/.test(after)
    // Remove the phrase only when it is a clean trailing/lead-in duration; otherwise the sentence needs it ("spent an hour fixing…").
    if (atEnd || lead) text = (lead ? before.slice(0, lead.index) : before) + ' ' + after
  }
  text = text.replace(/\s+/g, ' ').trim()
  const project = findName(raw, projects) ?? undefined
  let title = text, details: string | undefined
  if (text.length > 120) {   // a spoken note: first sentence is the title, the rest is the details
    const m = /^(.{12,140}?[.!?])\s+(.*)$/.exec(text)
    if (m) { title = m[1]; details = m[2] } else { const cut = text.lastIndexOf(' ', 100); title = text.slice(0, cut > 20 ? cut : 100); details = text.slice(title.length) }
  }
  return { title: tidy(title), details: details ? tidy(details, true) : undefined, minutes, project }
}

/** "heard = Written" lines → replacements applied to a transcript (whole-word, case-insensitive). */
export function applyVocabulary(text: string, vocab: string): string {
  let out = text
  for (const line of vocab.split(/\r?\n/)) {
    const i = line.indexOf('='); if (i < 1) continue
    const from = line.slice(0, i).trim(), to = line.slice(i + 1).trim(); if (!from || !to) continue
    out = out.replace(new RegExp(`(?<![\\w])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\w])`, 'gi'), to)
  }
  return out
}

/** Whisper invents text for silence ("Thank you.", "[BLANK_AUDIO]"); drop those. */
export function isNoise(text: string): boolean {
  const t = text.toLowerCase().replace(/[^\p{L}\p{M}\s\[\]_]/gu, '').trim()      // letters of ANY script (Hindi, Tamil, Chinese, ...), not just a-z
  return !t || /^\[?\(?(blank_audio|silence|music|noise|inaudible)\)?\]?$/.test(t) || /^(you|thank you|thanks for watching|bye|okay)$/.test(t)
}
