// The night in progress: owns the audio engine, the recorder, the wake lock,
// checkpoints to IndexedDB, and the wake alarm.
import { account, nightsChanged, sync } from './lib/api.ts'
import { loadSettings, putNight } from './lib/db.ts'
import { notifyLocal } from './lib/notify.ts'
import { createStore } from './lib/store.ts'
import { makeBand, metersPerBin, type Sample } from './sonar/dsp.ts'
import { playChime, startEngine, type Engine } from './sonar/engine.ts'
import { Recorder } from './sonar/night.ts'

type Status = 'idle' | 'starting' | 'running' | 'error'
export const session = createStore<{ status: Status; error: string | null; sample: Sample | null; startedAt: number | null; alarmAt: number | null; morning: string | null; mpb: number }>({
  status: 'idle',
  error: null,
  sample: null,
  startedAt: null,
  alarmAt: null,
  morning: null,
  mpb: 0.043,
})

const listeners = new Set<(s: Sample) => void>()
/** Every tracker sample (~9 per second), for live charts. */
export function onSample(fn: (s: Sample) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

let engine: Engine | null = null
let recorder: Recorder | null = null
let nightId = ''
let timers: number[] = []
let wakeLock: WakeLockSentinel | null = null

async function lockScreen() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen')
  } catch {
    wakeLock = null
  }
}

function onVisibility() {
  if (session.get().status !== 'running') return
  if (document.visibilityState === 'visible') void lockScreen()
  else void notifyLocal('Sonar Sleep paused', 'Keep the app open with the screen on so it can keep listening.', '/#/night', 'paused')
}

/** Next occurrence of HH:MM after `from`. */
export function nextTime(hhmm: string, from = Date.now()) {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(from)
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= from) d.setDate(d.getDate() + 1)
  return d.getTime()
}

async function checkpoint() {
  if (!recorder) return
  await putNight({ ...recorder.toNight(nightId, Date.now()), partial: true })
}

export async function startNight() {
  if (session.get().status === 'running' || session.get().status === 'starting') return
  const settings = loadSettings()
  session.set((s) => ({ ...s, status: 'starting', error: null, morning: null }))
  try {
    const start = Date.now()
    recorder = new Recorder(start)
    nightId = crypto.randomUUID()
    engine = await startEngine((sample) => {
      recorder?.add(Date.now(), sample)
      session.set((s) => ({ ...s, sample }))
      for (const fn of listeners) fn(sample)
    }, settings.gain)
    await lockScreen()
    document.addEventListener('visibilitychange', onVisibility)
    const alarmAt = settings.alarm ? nextTime(settings.wake, start) : null
    timers = [
      window.setInterval(() => void checkpoint(), 60_000),
      window.setInterval(() => {
        if (alarmAt && Date.now() >= alarmAt) void endNight(true)
      }, 5_000),
    ]
    session.set((s) => ({ ...s, status: 'running', startedAt: start, alarmAt, mpb: metersPerBin(makeBand(engine!.sampleRate)) }))
  } catch (e) {
    recorder = null
    session.set((s) => ({ ...s, status: 'error', error: e instanceof Error ? e.message : 'Could not start the sonar' }))
  }
}

export function setGain(g: number) {
  engine?.setGain(g)
}

/** Stops listening and saves the night. Returns its id, or null if nothing was recorded. */
export async function endNight(byAlarm = false): Promise<string | null> {
  timers.forEach(clearInterval)
  timers = []
  document.removeEventListener('visibilitychange', onVisibility)
  await wakeLock?.release().catch(() => {})
  wakeLock = null
  await engine?.stop().catch(() => {})
  engine = null
  const rec = recorder
  recorder = null
  let id: string | null = null
  if (rec && rec.seconds >= 60) {
    id = nightId
    await putNight(rec.toNight(id, Date.now()))
    nightsChanged.set((v) => v + 1)
    if (account.get().user) void sync().catch(() => {})
    if (byAlarm) {
      playChime()
      void notifyLocal('Good morning', 'Your night report is ready.', `/#/report/${id}`, 'morning')
    }
  }
  session.set((s) => ({ ...s, status: 'idle', error: null, sample: null, startedAt: null, alarmAt: null, morning: byAlarm ? id : null }))
  return id
}
