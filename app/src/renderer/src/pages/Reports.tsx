import { useEffect, useState } from 'react'
import { call, daysAgo, ymd } from '../hooks'
import { Chips, Icon, useToast } from '../ui'

export function Reports() {
  const toast = useToast()
  const [from, setFrom] = useState(daysAgo(90)); const [to, setTo] = useState(ymd()); const [md, setMd] = useState('')
  useEffect(() => { call<string>('reportMarkdown', from, to).then(setMd) }, [from, to])
  const save = async (name: string, c: string) => { const p = await window.ts.saveText(name, c); if (p) toast('Saved ' + p, { kind: 'ok' }) }
  const preset = (d: number) => { setFrom(daysAgo(d)); setTo(ymd()) }
  return (<><div className="pagehead"><h2>Reports</h2><span className="sub">Review-ready summary of any period</span></div>
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}><Chips value={'' as string} onChange={v => preset(+v)} options={[{ v: '30', label: '30 days' }, { v: '90', label: 'Quarter' }, { v: '180', label: '6 months' }, { v: '365', label: 'Year' }]} />
        <input type="date" aria-label="From" value={from} onChange={e => setFrom(e.target.value)} /><span className="mute">to</span><input type="date" aria-label="To" value={to} onChange={e => setTo(e.target.value)} /></div>
      <div className="row">
        <button className="btn pri" onClick={() => save(`review-${from}_${to}.md`, md)}><Icon name="file" /> Save Markdown</button>
        <button className="btn" onClick={async () => save(`entries-${from}_${to}.csv`, await call('entriesCsv', from, to))}>Save CSV</button>
        <button className="btn" onClick={() => navigator.clipboard.writeText(md).then(() => toast('Copied to clipboard', { kind: 'ok' }))}>Copy</button></div></div>
    <pre className="card" style={{ whiteSpace: 'pre-wrap', margin: 0, fontFamily: '"Cascadia Code",Consolas,monospace', fontSize: 13 }}>{md}</pre></>)
}
