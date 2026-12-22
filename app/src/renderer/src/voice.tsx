import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon, useToast } from './ui'

export type Phase = 'idle' | 'starting' | 'recording' | 'transcribing'
export interface Dictation { phase: Phase; secs: number; level: number; toggle: () => void; cancel: () => void }

let busyWith: symbol | null = null   // one recording at a time across all mic buttons

/** Record from the microphone, transcribe locally (Whisper in the main process), and hand back the text. Audio never leaves memory. */
export function useDictation(onText: (text: string) => void): Dictation {
  const toast = useToast()
  const [phase, setPhase] = useState<Phase>('idle'); const [secs, setSecs] = useState(0); const [level, setLevel] = useState(0)
  const me = useRef(Symbol('mic')); const cb = useRef(onText); cb.current = onText
  const r = useRef<{ stream?: MediaStream; rec?: MediaRecorder; chunks: Blob[]; ctx?: AudioContext; timer?: number; raf?: number; discard: boolean; t0: number }>({ chunks: [], discard: false, t0: 0 })

  const release = useCallback(() => {
    const s = r.current
    if (s.timer) clearInterval(s.timer); if (s.raf) cancelAnimationFrame(s.raf)
    s.stream?.getTracks().forEach(t => t.stop())            // turns the Windows microphone indicator off
    s.ctx?.close().catch(() => {}); s.stream = undefined; s.ctx = undefined; s.timer = undefined; s.raf = undefined
    if (busyWith === me.current) busyWith = null
    setLevel(0)
  }, [])

  const finish = useCallback(async () => {
    const s = r.current; const blob = new Blob(s.chunks, { type: s.rec?.mimeType || 'audio/webm' }); s.chunks = []
    release()
    if (s.discard) { setPhase('idle'); return }
    setPhase('transcribing'); busyWith = me.current
    try {
      const ctx = new AudioContext({ sampleRate: 16000 })
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer()); await ctx.close()
      const samples = new Float32Array(buf.getChannelData(0))
      const out = await window.ts.voice.transcribe(samples)
      if (out.silent || !out.text) toast("Didn't catch anything. Check that the right microphone is selected in Windows and speak a little closer.", { kind: 'info' })
      else cb.current(out.text)
    } catch (e: any) { toast(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'bad' }) }
    finally { if (busyWith === me.current) busyWith = null; setPhase('idle') }
  }, [release, toast])

  const start = useCallback(async () => {
    if (busyWith) return
    busyWith = me.current; setPhase('starting')
    try {
      const st = await window.ts.voice.status()
      if (!st.models.find(m => m.name === st.selected)?.installed) { toast('Voice model not installed yet. Open Settings → Voice and press Download (one time).', { kind: 'info' }); busyWith = null; setPhase('idle'); return }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      const s = r.current; s.stream = stream; s.chunks = []; s.discard = false; s.t0 = Date.now()
      const rec = new MediaRecorder(stream, MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? { mimeType: 'audio/webm;codecs=opus' } : undefined)
      rec.ondataavailable = e => { if (e.data.size) s.chunks.push(e.data) }
      rec.onstop = () => { void finish() }
      s.rec = rec; rec.start(250)
      // live level meter so you can see the mic is hearing you
      const ctx = new AudioContext(); s.ctx = ctx; const an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an)
      const data = new Uint8Array(an.fftSize); let last = 0
      const loop = (t: number) => { s.raf = requestAnimationFrame(loop); if (t - last < 70) return; last = t
        an.getByteTimeDomainData(data); let m = 0; for (const v of data) m = Math.max(m, Math.abs(v - 128)); setLevel(Math.min(1, m / 90)) }
      s.raf = requestAnimationFrame(loop)
      setSecs(0); s.timer = window.setInterval(() => { const n = Math.floor((Date.now() - s.t0) / 1000); setSecs(n); if (n >= 590) rec.state === 'recording' && rec.stop() }, 250)
      setPhase('recording')
    } catch (e: any) {
      release(); busyWith = null; setPhase('idle')
      const n = e?.name
      toast(n === 'NotAllowedError' || n === 'SecurityError' ? 'Microphone is blocked. In Windows: Settings → Privacy & security → Microphone → allow desktop apps.'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No microphone found. Plug one in or pick it in Windows sound settings.' : 'Could not start recording: ' + (e?.message ?? e), { kind: 'bad' })
    }
  }, [finish, release, toast])

  const stop = useCallback(() => { const rec = r.current.rec; if (rec && rec.state === 'recording') rec.stop() }, [])
  const cancel = useCallback(() => { const s = r.current; s.discard = true; if (s.rec && s.rec.state === 'recording') s.rec.stop(); else { release(); setPhase('idle') } }, [release])
  const toggle = useCallback(() => { if (phase === 'recording') stop(); else if (phase === 'idle') void start() }, [phase, start, stop])

  // Esc cancels (and must not also close the dialog/window that holds the field)
  useEffect(() => {
    if (phase !== 'recording') return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cancel() } }
    window.addEventListener('keydown', h, true); return () => window.removeEventListener('keydown', h, true)
  }, [phase, cancel])
  useEffect(() => () => { r.current.discard = true; const rec = r.current.rec; if (rec && rec.state === 'recording') rec.stop(); else release() }, [release])

  return { phase, secs, level, toggle, cancel }
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function MicButton({ d, label = 'Dictate' }: { d: Dictation; label?: string }) {
  const rec = d.phase === 'recording', busy = d.phase === 'transcribing' || d.phase === 'starting'
  return <button type="button" className={'mic' + (rec ? ' rec' : '') + (busy ? ' busy' : '')} onClick={d.toggle} disabled={busy}
    aria-pressed={rec} aria-label={rec ? 'Stop recording and transcribe' : busy ? 'Transcribing' : `${label} with your voice (Ctrl+M)`}
    title={rec ? 'Stop (Ctrl+M) · Esc cancels' : `${label} (Ctrl+M)`} style={rec ? { ['--lvl' as any]: d.level } : undefined}>
    <Icon name={rec ? 'stop' : 'mic'} size={15} />
  </button>
}

/** Visible + announced status line while a dictation is active. */
export function DictationStatus({ d }: { d: Dictation }) {
  if (d.phase === 'idle') return <div className="sr" role="status" aria-live="polite" />
  return <div className="dstat" role="status" aria-live="polite">
    {d.phase === 'recording' && <><i className="recdot" aria-hidden="true" /><b>Recording {mmss(d.secs)}</b>
      <span className="meter" aria-hidden="true"><i style={{ width: Math.round(d.level * 100) + '%' }} /></span>
      <span className="mute small">Speak naturally, e.g. “Code review for Tracker, 45 minutes”. Click the mic or <kbd>Ctrl</kbd>+<kbd>M</kbd> to finish · <kbd>Esc</kbd> cancels</span></>}
    {d.phase === 'starting' && <span className="mute">Starting microphone…</span>}
    {d.phase === 'transcribing' && <><span className="spin" aria-hidden="true" /><b>Transcribing on this PC…</b></>}
  </div>
}
