import { app } from 'electron'
import { Worker } from 'node:worker_threads'
import { join, sep } from 'node:path'
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { applyVocabulary, isNoise } from '../core/spoken'

/** Whisper English models (quantised 8-bit ONNX). Sizes are the downloaded files, measured from the model hub. */
export const MODELS = {
  'tiny': { id: 'onnx-community/whisper-tiny', mb: 41, note: 'Any language, fastest', multi: true },
  'base': { id: 'onnx-community/whisper-base', mb: 77, note: 'Any language, more accurate', multi: true },
  'small': { id: 'onnx-community/whisper-small', mb: 249, note: 'Any language, best accuracy (slower; the only one usable for Hindi/Tamil)', multi: true },
  'tiny.en': { id: 'onnx-community/whisper-tiny.en', mb: 41, note: 'English only, fastest', multi: false },
  'base.en': { id: 'onnx-community/whisper-base.en', mb: 77, note: 'English only, more accurate (recommended)', multi: false }
} as const
export type ModelName = keyof typeof MODELS
export const isModel = (n: unknown): n is ModelName => typeof n === 'string' && Object.prototype.hasOwnProperty.call(MODELS, n)

const modelsDir = () => join(app.getPath('userData'), 'models')
const marker = (n: ModelName) => join(modelsDir(), `.installed-${n}`)
const workerFile = () => join(__dirname, 'voiceWorker.js').replace('app.asar' + sep, 'app.asar.unpacked' + sep)

export const MAX_SECONDS = 600, MIN_SECONDS = 0.4, RATE = 16000

export function status(selected: string) {
  return { selected: isModel(selected) ? selected : 'base.en', busy, models: (Object.keys(MODELS) as ModelName[]).map(n => ({ name: n, mb: MODELS[n].mb, note: MODELS[n].note, multi: MODELS[n].multi, installed: existsSync(marker(n)) })) }
}

let busy: 'download' | 'transcribe' | null = null
let seq = 0

function spawn(remote: boolean): Worker {
  mkdirSync(modelsDir(), { recursive: true })
  return new Worker(workerFile(), { workerData: { modelsDir: modelsDir(), remote } })
}

/** Send one request to a worker and resolve with its final message; progress messages go to onProgress. */
function request(w: Worker, msg: Record<string, unknown>, transfer: ArrayBuffer[] = [], onProgress?: (p: any) => void, timeoutMs = 180_000): Promise<any> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    const to = setTimeout(() => { cleanup(); reject(new Error('Voice engine timed out')) }, timeoutMs)
    const onMsg = (m: any) => { if (m.id !== id) return; if (m.progress) return onProgress?.(m.progress); cleanup(); m.error ? reject(new Error(m.error)) : resolve(m) }
    const onErr = (e: Error) => { cleanup(); reject(e) }
    const onExit = (code: number) => { cleanup(); reject(new Error(`Voice engine stopped (code ${code})`)) }
    const cleanup = () => { clearTimeout(to); w.off('message', onMsg); w.off('error', onErr); w.off('exit', onExit) }
    w.on('message', onMsg); w.on('error', onErr); w.on('exit', onExit)
    w.postMessage({ id, ...msg }, transfer)
  })
}

/** One-off download. The ONLY network use of the voice feature; runs when the user presses Download. */
export async function install(name: ModelName, onProgress: (pct: number, file: string) => void): Promise<void> {
  if (busy) throw new Error('Voice engine is busy')
  busy = 'download'
  const w = spawn(true); const files = new Map<string, { loaded: number; total: number }>()
  try {
    await request(w, { cmd: 'load', model: MODELS[name].id }, [], p => {
      files.set(p.file, { loaded: p.loaded, total: p.total })
      // small config files finish first, so measure against the known download size instead of the files seen so far
      let l = 0; files.forEach(f => { l += f.loaded })
      onProgress(Math.min(99, Math.round((l / (MODELS[name].mb * 1e6)) * 100)), p.file)
    }, 15 * 60_000)
    writeFileSync(marker(name), new Date().toISOString())
    onProgress(100, '')
  } finally { busy = null; await w.terminate() }
}

export function remove(name: ModelName) {
  rmSync(marker(name), { force: true })
  rmSync(join(modelsDir(), ...MODELS[name].id.split('/')), { recursive: true, force: true })
  stopWorker()
}

let worker: Worker | null = null, idle: NodeJS.Timeout | null = null, chain: Promise<unknown> = Promise.resolve()
function stopWorker() { if (idle) clearTimeout(idle); idle = null; const w = worker; worker = null; w?.terminate() }
app.on('will-quit', stopWorker)

/**
 * Decide whether a clip contains speech, and bring it to a level the model likes.
 * Speech is detected by how much the loudness VARIES (loud words, quiet gaps), not by absolute volume: a quiet microphone
 * still has that variation, while room hum / fan noise / digital silence is flat. Measured on real recordings: speech peaking
 * at only 0.002-0.017 (-55 dBFS) was wrongly dropped by the old absolute-level gate.
 */
export function prepare(samples: Float32Array): { s: Float32Array; silent: boolean } {
  let peak = 0
  for (let i = 0; i < samples.length; i++) { const v = Math.abs(samples[i]); if (v > peak) peak = v }
  if (peak < 0.0005) return { s: samples, silent: true }                       // digital silence / dead mic
  const F = 480, frames: number[] = []                                          // 30 ms frames at 16 kHz
  for (let i = 0; i + F <= samples.length; i += F) { let e = 0; for (let j = i; j < i + F; j++) e += samples[j] * samples[j]; frames.push(Math.sqrt(e / F)) }
  if (frames.length < 8) return { s: samples, silent: true }
  const sorted = [...frames].sort((x, y) => x - y)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  const floor = Math.max(at(0.2), 1e-7), loud = at(0.95)
  if (loud / floor < 3) return { s: samples, silent: true }                      // flat: noise or hum, not speech
  const gain = peak < 0.5 ? Math.min(300, 0.8 / peak) : 1                       // quiet microphones transcribe poorly
  if (gain > 1.05) { const o = new Float32Array(samples.length); for (let i = 0; i < o.length; i++) o[i] = Math.max(-1, Math.min(1, samples[i] * gain)); return { s: o, silent: false } }
  return { s: samples, silent: false }
}

export interface Transcript { text: string; silent?: boolean; ms: number }

export function transcribe(raw: unknown, model: ModelName, vocab: string, lang = ''): Promise<Transcript> {
  if (!(raw instanceof Float32Array)) return Promise.reject(new Error('Bad audio'))
  if (raw.length < MIN_SECONDS * RATE) return Promise.reject(new Error('That was too short. Hold the mic a little longer.'))
  if (raw.length > MAX_SECONDS * RATE) return Promise.reject(new Error('Recording is longer than 10 minutes.'))
  if (!existsSync(marker(model))) return Promise.reject(new Error('Voice model not installed. Download it in Settings → Voice.'))
  const run = async (): Promise<Transcript> => {
    const t0 = Date.now(); const { s, silent } = prepare(raw)
    if (silent) return { text: '', silent: true, ms: 0 }
    busy = 'transcribe'
    try {
      worker ??= spawn(false)
      if (idle) clearTimeout(idle)
      const copy = new Float32Array(s)                              // own buffer so we can transfer it
      const r = await request(worker, { cmd: 'transcribe', model: MODELS[model].id, samples: copy, language: MODELS[model].multi && /^[a-z]{2,20}$/i.test(lang) ? lang.toLowerCase() : undefined }, [copy.buffer as ArrayBuffer])
      let text = String(r.text ?? '').replace(/\s+/g, ' ').trim()
      text = applyVocabulary(text, vocab)
      return isNoise(text) ? { text: '', silent: true, ms: Date.now() - t0 } : { text, ms: Date.now() - t0 }
    } catch (e) { stopWorker(); throw e }
    finally { busy = null; idle = setTimeout(stopWorker, 3 * 60_000) }   // free the model's memory when not dictating
  }
  const p = chain.then(run, run); chain = p.catch(() => undefined); return p
}
