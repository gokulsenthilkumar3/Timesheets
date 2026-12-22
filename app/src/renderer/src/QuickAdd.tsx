import { useEffect, useState } from 'react'
import { EntryForm } from './EntryForm'

export function QuickAdd() {
  const [sig, setSig] = useState(0)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') window.ts.closeQuick() }
    window.addEventListener('keydown', esc)
    const off = window.ts.onFocus(() => setSig(s => s + 1))
    return () => { window.removeEventListener('keydown', esc); off() }
  }, [])
  return <div className="quick"><h2>Quick add <span className="mute small" style={{ fontWeight: 400 }}>Enter = log · Esc = close</span></h2>
    <EntryForm focusSignal={sig} onDone={() => setTimeout(() => window.ts.closeQuick(), 350)} /></div>
}
