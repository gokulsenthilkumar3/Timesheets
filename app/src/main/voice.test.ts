import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, existsSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const h = vi.hoisted(() => ({ dir: '', spawned: 0, last: null as any, reply: null as null | ((m: any, w: any) => void) }))
vi.mock('electron', () => ({ app: { getPath: () => h.dir, on: vi.fn() } }))
vi.mock('node:worker_threads', async () => {
  const { EventEmitter } = await import('node:events')
  class Worker extends EventEmitter {
    constructor(public file: string, public opts: any) { super(); h.spawned++; h.last = this }
    postMessage(m: any) { setImmediate(() => h.reply?.(m, this)) }
    terminate() { return Promise.resolve(0) }
  }
  return { Worker }
})
import * as voice from './voice'

// speech-like test audio: bursts of noise ("words") with quiet gaps, so it passes the speech detector
const audio = (sec: number, amp = 0.3) => { const n = Math.round(sec * voice.RATE), o = new Float32Array(n); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  for (let i = 0; i < n; i++) { const w = Math.max(0, Math.sin((i / voice.RATE) * 2 * Math.PI * 2.2)) ** 2; o[i] = (rnd() * 2 * w + rnd() * 0.02) * amp } return o }
const install = (n: string) => { mkdirSync(join(h.dir, 'models'), { recursive: true }); writeFileSync(join(h.dir, 'models', `.installed-${n}`), 'x') }
beforeEach(() => { h.dir = mkdtempSync(join(tmpdir(), 'tsv-')); h.spawned = 0; h.reply = (m, w) => w.emit('message', { id: m.id, text: ' hello   world ' }) })
afterEach(() => { rmSync(h.dir, { recursive: true, force: true }) })

describe('voice engine (main process, worker faked)', () => {
  it('knows its four models and rejects anything else', () => {
    for (const n of ['tiny', 'base', 'tiny.en', 'base.en']) expect(voice.isModel(n)).toBe(true)
    for (const n of ['large', '', null, undefined, '__proto__', 'constructor', 42]) expect(voice.isModel(n as any)).toBe(false)
  })
  it('status reports installed models and falls back to base.en', () => {
    install('tiny.en'); const s = voice.status('nonsense')
    expect(s.selected).toBe('base.en'); expect(s.models.find(m => m.name === 'tiny.en')!.installed).toBe(true); expect(s.models.find(m => m.name === 'base')!.multi).toBe(true)
  })
  it('refuses bad audio, too short, too long and a missing model', async () => {
    await expect(voice.transcribe('x', 'base.en', '')).rejects.toThrow(/Bad audio/)
    await expect(voice.transcribe(audio(0.1), 'base.en', '')).rejects.toThrow(/too short/)
    await expect(voice.transcribe(new Float32Array(voice.MAX_SECONDS * voice.RATE + 1), 'base.en', '')).rejects.toThrow(/10 minutes/)
    await expect(voice.transcribe(audio(2), 'base.en', '')).rejects.toThrow(/not installed/)
  })
  it('silence never reaches the engine', async () => {
    install('base.en'); const r = await voice.transcribe(new Float32Array(2 * voice.RATE), 'base.en', ''); expect(r.silent).toBe(true); expect(h.spawned).toBe(0)
  })
  it('transcribes, tidies whitespace and applies the vocabulary', async () => {
    install('base.en'); const r = await voice.transcribe(audio(2), 'base.en', 'world=Earth'); expect(r.text).toBe('hello Earth')
  })
  it('hallucinated noise ("thank you." on a quiet clip) is dropped', async () => {
    install('base.en'); h.reply = (m, w) => w.emit('message', { id: m.id, text: ' [BLANK_AUDIO] ' }); const r = await voice.transcribe(audio(2), 'base.en', ''); expect(r.silent).toBe(true)
  })
  it('passes a language only to multilingual models and only when it looks like one', async () => {
    const seen: any[] = []; h.reply = (m, w) => { seen.push(m.language); w.emit('message', { id: m.id, text: 'vanakkam' }) }
    install('base'); install('base.en')
    await voice.transcribe(audio(2), 'base', '', 'Tamil'); await voice.transcribe(audio(2), 'base', '', 'tamil; drop'); await voice.transcribe(audio(2), 'base.en', '', 'tamil'); await voice.transcribe(audio(2), 'base', '', '')
    expect(seen).toEqual(['tamil', undefined, undefined, undefined])
  })
  it('a worker error surfaces as an error and the next call starts a fresh worker', async () => {
    install('base.en'); h.reply = (m, w) => w.emit('message', { id: m.id, error: 'boom' })
    await expect(voice.transcribe(audio(2), 'base.en', '')).rejects.toThrow('boom')
    h.reply = (m, w) => w.emit('message', { id: m.id, text: 'ok again' }); expect((await voice.transcribe(audio(2), 'base.en', '')).text).toBe('ok again'); expect(h.spawned).toBe(1)   // the failed worker was discarded; a new one was started
  })
  it('requests are serialised, one after another', async () => {
    install('base.en'); let live = 0, max = 0
    h.reply = (m, w) => { live++; max = Math.max(max, live); setTimeout(() => { live--; w.emit('message', { id: m.id, text: 'x y z' }) }, 5) }
    await Promise.all([voice.transcribe(audio(2), 'base.en', ''), voice.transcribe(audio(2), 'base.en', ''), voice.transcribe(audio(2), 'base.en', '')]); expect(max).toBe(1)
  })
  it('install reports capped progress against the known size, writes the marker, and only one install at a time', async () => {
    const pcts: number[] = []
    h.reply = (m, w) => { w.emit('message', { id: m.id, progress: { file: 'a.onnx', loaded: 20e6, total: 40e6 } }); w.emit('message', { id: m.id, progress: { file: 'a.onnx', loaded: 90e6, total: 40e6 } }); w.emit('message', { id: m.id, ok: true }) }
    const p = voice.install('tiny.en', x => pcts.push(x)); await expect(voice.install('base.en', () => {})).rejects.toThrow(/busy/); await p
    expect(Math.max(...pcts.slice(0, -1))).toBeLessThanOrEqual(99); expect(pcts.at(-1)).toBe(100); expect(voice.status('tiny.en').models.find(m => m.name === 'tiny.en')!.installed).toBe(true)
    expect(h.last.opts.workerData.remote).toBe(true)
  })
  it('remove deletes the marker and the model folder', () => {
    install('tiny.en'); mkdirSync(join(h.dir, 'models', 'onnx-community', 'whisper-tiny.en'), { recursive: true })
    voice.remove('tiny.en'); expect(existsSync(join(h.dir, 'models', '.installed-tiny.en'))).toBe(false); expect(existsSync(join(h.dir, 'models', 'onnx-community', 'whisper-tiny.en'))).toBe(false)
  })
})

describe('prepare(): speech detection that works for quiet microphones', () => {
  // speech-like: words (modulated noise bursts) separated by quiet gaps, at a chosen peak level
  const speech = (peak: number, sec = 3) => { const n = sec * 16000, o = new Float32Array(n); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
    for (let i = 0; i < n; i++) { const t = i / 16000, word = Math.max(0, Math.sin(t * 2 * Math.PI * 2.2)) ** 2; o[i] = (rnd() * 2 * word + rnd() * 0.02) * peak } return o }
  const flat = (amp: number, sec = 3) => { const n = sec * 16000, o = new Float32Array(n); let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5; for (let i = 0; i < n; i++) o[i] = rnd() * 2 * amp; return o }
  const peakOf = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  it('normal and loud speech is accepted untouched or lightly scaled', () => { expect(voice.prepare(speech(0.6)).silent).toBe(false) })
  it('very quiet speech (peak 0.003, like a low-gain laptop mic) is accepted and brought up to a usable level', () => {
    const r = voice.prepare(speech(0.003)); expect(r.silent).toBe(false); expect(peakOf(r.s)).toBeGreaterThan(0.5)
  })
  it('digital silence and a dead microphone are silent', () => { expect(voice.prepare(new Float32Array(48000)).silent).toBe(true); expect(voice.prepare(flat(0.0001)).silent).toBe(true) })
  it('steady background noise is silent, at any volume (so nothing is invented from fan hum)', () => {
    for (const a of [0.002, 0.02, 0.2]) expect(voice.prepare(flat(a)).silent, 'amp ' + a).toBe(true)
  })
  it('a clip that is too short to measure is silent', () => { expect(voice.prepare(new Float32Array(2000).fill(0.5)).silent).toBe(true) })
  it('never clips: output stays within -1..1', () => { const r = voice.prepare(speech(0.4)); expect(peakOf(r.s)).toBeLessThanOrEqual(1) })
})
