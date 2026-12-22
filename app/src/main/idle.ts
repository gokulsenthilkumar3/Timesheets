import { powerMonitor, ipcMain, app } from 'electron'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { IdleTracker } from '../core/idle'
import * as api from './api'

const tracker = new IdleTracker(600)
// Test hook only (launch flag --ts-test-hooks): pretend the OS idle counter was `base` seconds at `at`, and keeps counting up like the real one.
let override: { base: number; at: number } | null = null

/** Minutes of no keyboard/mouse before "away"; Settings -> General. 0 = off. Default 10. */
function thresholdSec(): number {
  const raw = api.getSettings().idle_detect_min
  const v = raw === undefined || raw === '' ? 10 : Number(raw)
  return Number.isFinite(v) && v >= 0 ? Math.min(v, 720) * 60 : 600
}
/** Being away only matters while time is being counted: checked in, not checked out, not already on a break. */
function counting(): boolean { try { const t = api.today(); return !!t.day?.checkin_at && !t.day?.checkout_at && !t.onBreak } catch { return false } }
const idleNow = () => override ? override.base + (override.at === 0 ? 0 : Math.floor((Date.now() - override.at) / 1000)) : powerMonitor.getSystemIdleTime()

export function initIdle(onAway: (seconds: number) => void) {
  const found = (ev: { start: number; end: number; seconds: number } | null) => { if (ev) { api.recordAway(ev.start, ev.end); onAway(ev.seconds) } }
  const testMode = process.argv.includes('--ts-test-hooks'), trace = process.argv.includes('--ts-idle-trace')   // trace: one line per sample, to idle-trace.log in the data folder
  const log = (o: object) => { if (trace) try { appendFileSync(join(app.getPath('userData'), 'idle-trace.log'), JSON.stringify(o) + '\n') } catch { /* diagnostics only */ } }
  const sample = () => { try { tracker.thresholdSec = thresholdSec(); const now = Date.now(), idle = idleNow(), act = counting(); const ev = tracker.sample(now, idle, act); log({ t: new Date(now).toISOString().slice(11, 23), idle, act, thr: tracker.thresholdSec, away: tracker.isAway, ev }); found(ev) } catch (e) { console.error('idle', e) } }
  const lockIn = () => { try { tracker.thresholdSec = thresholdSec(); tracker.lock(Date.now(), idleNow(), counting()) } catch (e) { console.error('idle', e) } }
  const lockOut = () => { try { tracker.thresholdSec = thresholdSec(); found(tracker.unlock(Date.now())) } catch (e) { console.error('idle', e) } }
  setInterval(sample, testMode ? 1000 : 5000)
  powerMonitor.on('lock-screen', lockIn); powerMonitor.on('suspend', lockIn)
  powerMonitor.on('unlock-screen', lockOut); powerMonitor.on('resume', lockOut)
  if (testMode) ipcMain.handle('test:idle', (_e, v: number | null) => { override = v === null ? null : { base: Number(v), at: Number(v) === 0 ? 0 : Date.now() }; return true })
}
