import { useEffect, useState } from 'react'
import { call, daysAgo, ymd } from '../hooks'

export function Reports() {
  const [from, setFrom] = useState(daysAgo(90)); const [to, setTo] = useState(ymd()); const [md, setMd] = useState(''); const [msg, setMsg] = useState('')
  useEffect(() => { call<string>('reportMarkdown', from, to).then(setMd) }, [from, to])
  const save = async (name: string, c: string) => { const p = await window.ts.saveText(name, c); if (p) setMsg('Saved ' + p) }
  return (<><h2>Reports &amp; export</h2>
    <div className="row card"><input type="date" value={from} onChange={e => setFrom(e.target.value)} /><input type="date" value={to} onChange={e => setTo(e.target.value)} />
      <button className="btn pri" onClick={() => save(`review-${from}_${to}.md`, md)}>Save Markdown</button>
      <button className="btn" onClick={async () => save(`entries-${from}_${to}.csv`, await call('entriesCsv', from, to))}>Save CSV</button>
      <button className="btn" onClick={() => navigator.clipboard.writeText(md).then(() => setMsg('Copied'))}>Copy</button>
      <button className="btn" onClick={async () => setMsg(`Imported ${await window.ts.importCsv()} rows from old log.csv`)}>Import old log.csv</button>
      <button className="btn" onClick={async () => setMsg('Backup: ' + await window.ts.backupNow())}>Backup now</button>
      <span className="mute">{msg}</span></div>
    <pre className="card" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{md}</pre></>)
}
