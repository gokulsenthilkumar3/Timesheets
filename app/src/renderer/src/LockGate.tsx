import { ReactNode, useEffect, useRef, useState } from 'react'
import { Icon } from './ui'

/** Shows children only while unlocked. Locked UI never renders any data. */
export function LockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState<boolean | null>(null)
  const [pin, setPin] = useState(''); const [err, setErr] = useState(''); const [wait, setWait] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { window.ts.lockState().then(s => { setLocked(s.locked); setWait(s.retryInMs) }); return window.ts.onLockChanged(l => { setLocked(l); setPin(''); setErr('') }) }, [])
  useEffect(() => { if (wait <= 0) return; const t = setInterval(() => setWait(w => Math.max(0, w - 1000)), 1000); return () => clearInterval(t) }, [wait > 0])
  useEffect(() => { if (locked) input.current?.focus() }, [locked, wait])
  if (locked === null) return null
  if (!locked) return <>{children}</>
  async function submit() {
    const r = await window.ts.unlock(pin); setPin('')
    if (r.ok) setLocked(false); else { setErr(r.error ?? 'Wrong PIN'); setWait(r.retryInMs ?? 0) }
  }
  return (
    <div style={{ height: '100vh', display: 'grid', placeItems: 'center' }}>
      <div className="card" style={{ width: 320, textAlign: 'center' }}>
        <div style={{ color: "var(--acc)" }}><Icon name="lock" size={34} /></div><h2 style={{ margin: '6px 0 12px' }}>Timesheets is locked</h2>
        <input ref={input} type="password" autoFocus value={pin} disabled={wait > 0} onChange={e => setPin(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && pin && submit()} placeholder="Enter PIN" style={{ width: '100%', textAlign: 'center', fontSize: 18 }} />
        {err && <div style={{ color: 'var(--bad)', marginTop: 8 }}>{wait > 0 ? `${err}. Try again in ${Math.ceil(wait / 1000)}s` : err}</div>}
        <button className="btn pri" style={{ marginTop: 12, width: '100%' }} disabled={!pin || wait > 0} onClick={submit}>Unlock</button>
      </div></div>)
}
