import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon, Modal } from './ui'

export interface Command { id: string; label: string; icon: string; hint?: string; run: () => void }

export function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState(''); const [sel, setSel] = useState(0)
  const list = useMemo(() => { const t = q.toLowerCase().trim(); return commands.filter(c => !t || c.label.toLowerCase().includes(t)) }, [q, commands])
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  useEffect(() => setSel(0), [q])
  const run = (c?: Command) => { if (c) { onClose(); c.run() } }
  return (
    <Modal title="Command palette" onClose={onClose} width={560}>
      <input ref={ref} value={q} placeholder="Type a command or page…" aria-label="Command" style={{ width: '100%' }} onChange={e => setQ(e.target.value)}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(list.length - 1, s + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) } else if (e.key === 'Enter') run(list[sel]) }} />
      <ul role="listbox" aria-label="Commands" className="pal" style={{ width: 'auto', padding: 0, margin: '8px 0 0', listStyle: 'none' }}>
        {list.map((c, i) => <li key={c.id} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(c)}
          style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', borderRadius: 8, cursor: 'pointer', background: i === sel ? 'var(--panel2)' : undefined }}>
          <Icon name={c.icon} /><span>{c.label}</span>{c.hint && <kbd style={{ marginLeft: 'auto' }}>{c.hint}</kbd>}</li>)}
        {!list.length && <li className="mute" style={{ padding: 10 }}>No matching command</li>}
      </ul>
    </Modal>)
}
