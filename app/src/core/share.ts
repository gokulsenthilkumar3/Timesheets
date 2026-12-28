/** Shared time: when tasks overlap, every second is counted once and split between them. Pure, no DB. Times are epoch ms. */
export interface ShareSpan { id: number; entry: number; start: number; end: number; weight: number }
export interface ShareResult {
  /** whole seconds each entry earns; together they add up to the time actually covered */
  entry: Map<number, number>
  /** seconds each span earns (not rounded) */
  span: Map<number, number>
  /** sets of entries that overlap each other, with how long at least two of them ran together */
  groups: { entries: number[]; seconds: number }[]
}

export function shareTime(spans: ShareSpan[]): ShareResult {
  const live = spans.filter(s => s.end > s.start)
  const span = new Map(spans.map(s => [s.id, 0])); const raw = new Map(spans.map(s => [s.entry, 0]))
  const parent = new Map(spans.map(s => [s.entry, s.entry]))
  const find = (x: number): number => (parent.get(x) === x ? x : find(parent.get(x)!))
  const together: { entry: number; ms: number }[] = []
  const cuts = [...new Set(live.flatMap(s => [s.start, s.end]))].sort((a, b) => a - b)
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i]
    const on = live.filter(s => s.start <= a && s.end >= b); if (!on.length) continue
    const weights = new Map(on.map(s => [s.entry, s.weight])); const total = [...weights.values()].reduce((x, y) => x + y, 0)
    for (const s of on) {
      const own = on.filter(x => x.entry === s.entry).length                       // an entry overlapping itself still counts once
      const part = ((total > 0 ? weights.get(s.entry)! / total : 1 / weights.size) * (b - a)) / 1000 / own
      span.set(s.id, span.get(s.id)! + part); raw.set(s.entry, raw.get(s.entry)! + part)
    }
    if (weights.size > 1) { const ids = [...weights.keys()]; ids.slice(1).forEach(x => parent.set(find(x), find(ids[0]))); together.push({ entry: ids[0], ms: b - a }) }
  }
  const byRoot = new Map<number, number[]>(); for (const e of raw.keys()) byRoot.set(find(e), [...(byRoot.get(find(e)) ?? []), e])
  const entry = new Map<number, number>(); const groups: ShareResult['groups'] = []
  for (const [root, ids] of byRoot) {
    if (ids.length === 1) {   // nothing shared: the plain sum of its sessions, each rounded like everywhere else
      const mine = live.filter(s => s.entry === ids[0]); const self = mine.some((x, i) => mine.some((y, j) => j > i && x.start < y.end && y.start < x.end))
      entry.set(ids[0], self ? Math.round(raw.get(ids[0])!) : mine.reduce((t, s) => t + Math.round((s.end - s.start) / 1000), 0)); continue
    }
    // round so that the parts still add up to the whole
    let left = Math.round(ids.reduce((t, e) => t + raw.get(e)!, 0)) - ids.reduce((t, e) => t + Math.floor(raw.get(e)!), 0)
    for (const e of [...ids].sort((x, y) => (raw.get(y)! % 1) - (raw.get(x)! % 1))) entry.set(e, Math.floor(raw.get(e)!) + (left-- > 0 ? 1 : 0))
    groups.push({ entries: ids, seconds: Math.round(together.filter(t => find(t.entry) === root).reduce((t, x) => t + x.ms, 0) / 1000) })
  }
  return { entry, span, groups }
}
