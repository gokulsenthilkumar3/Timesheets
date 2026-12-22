/**
 * Runs Whisper (ONNX, CPU) off the main thread. Two kinds of worker exist:
 *  - remote=false: transcription. Remote model access is DISABLED, so it can never touch the network.
 *  - remote=true : the one-off model download, started only by the user's click in Settings.
 */
import { parentPort, workerData } from 'node:worker_threads'

const { modelsDir, remote } = workerData as { modelsDir: string; remote: boolean }
const port = parentPort!
const pipes = new Map<string, Promise<any>>()

async function load(model: string, onProgress?: (p: { file: string; loaded: number; total: number }) => void) {
  let p = pipes.get(model)
  if (!p) {
    p = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers')
      env.cacheDir = modelsDir; env.allowLocalModels = true; env.allowRemoteModels = remote
      return pipeline('automatic-speech-recognition', model, {
        dtype: 'q8', device: 'cpu',
        progress_callback: (e: any) => { if (e.status === 'progress' && onProgress) onProgress({ file: e.file, loaded: e.loaded ?? 0, total: e.total ?? 0 }) }
      })
    })()
    pipes.set(model, p); p.catch(() => pipes.delete(model))
  }
  return p
}

port.on('message', async (m: { id: number; cmd: 'load' | 'transcribe'; model: string; samples?: Float32Array; language?: string }) => {
  try {
    if (m.cmd === 'load') {
      await load(m.model, p => port.postMessage({ id: m.id, progress: p }))
      port.postMessage({ id: m.id, ok: true })
    } else {
      const asr = await load(m.model)
      // A decoder that gets stuck repeats one token forever (seen on Hindi): forbid repeating the same 4 tokens, and cap the length by audio duration.
      const secs = m.samples!.length / 16000
      const lang = m.language ? { language: m.language, task: 'transcribe' } : {}
      const guarded = { chunk_length_s: 30, stride_length_s: 5, no_repeat_ngram_size: 4, max_new_tokens: Math.min(440, Math.round(40 + secs * 24)), ...lang }
      let out: any
      try { out = await asr(m.samples!, guarded) }
      catch (e: any) {
        // the guards can leave the decoder with nothing to decode on odd clips ("token_ids must be a non-empty array"): retry plain, then give up quietly
        try { out = await asr(m.samples!, { chunk_length_s: 30, stride_length_s: 5, ...lang }) } catch { out = { text: '' } }
      }
      port.postMessage({ id: m.id, text: String(out.text ?? '') })
    }
  } catch (e: any) {
    port.postMessage({ id: m.id, error: String(e?.message ?? e) })
  }
})
