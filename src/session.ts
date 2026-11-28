// The night in progress: owns the audio engine, the recorder, the wake lock,
// checkpoints to IndexedDB, and the wake alarm.
import { account, nightsChanged, sync } from './lib/api.ts'
import { deleteLocalNight, putNight } from './lib/db.ts'
import { notifyLocal } from './lib/notify.ts'
import { settings } from './lib/settings.ts'
import { createStore } from './lib/store.ts'
import { keepAwake } from './lib/wakeLock.ts'
import { makeBand, metersPerBin, type Sample } from './sonar/dsp.ts'
import { playChime, startEngine, type Engine } from './sonar/engine.ts'
import { Recorder } from './sonar/night.ts'

type Status = 'idle' | 'starting' | 'running' | 'error'

/** Night lifecycle; changes rarely, so any screen can subscribe cheaply. */
export const session = createStore<{
  status: Status
  error: string | null
  startedAt: number | null
  alarmAt: number | null
  /** Id of the night the alarm just ended, to greet the sleeper. */
  morning: string | null
  /** Metres per range bin for the running sample rate. */
  mpb: number
}>({ status: 'idle', error: null, startedAt: null, alarmAt: null, morning: null, mpb: 0.043 })

/** Latest tracker sample (~9 per second). Only live views subscribe to it. */
export const live = createStore<Sample | null>(null)

let engine: Engine | null = null
let recorder: Recorder | null = null
let nightId = ''
let timers: number[] = []
let releaseAwake = () => {}

function onVisibility() {
  if (session.get().status === 'running' && document.visibilityState === 'hidden')
    void notifyLocal('Sonar Sleep paused', 'Keep the app open with the screen on so it can keep listening.', '/#/night', 'paused')
}

/** Next occurrence of HH:MM after `from`. */
function nextTime(hhmm: string, from = Date.now()) {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(from)
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= from) d.setDate(d.getDate() + 1)
  return d.getTime()
}

async function checkpoint() {
  if (!recorder) return
  await putNight({ ...recorder.toNight(nightId, Date.now(), false), partial: true })
}

export async function startNight() {
  if (session.get().status === 'running' || session.get().status === 'starting') return
  const { gain, alarm, wake } = settings.get()
  session.set((s) => ({ ...s, status: 'starting', error: null, morning: null }))
  try {
    const start = Date.now()
    recorder = new Recorder(start)
    nightId = crypto.randomUUID()
    engine = await startEngine((sample) => {
      recorder?.add(Date.now(), sample)
      live.set(sample)
    }, gain)
    releaseAwake = keepAwake()
    document.addEventListener('visibilitychange', onVisibility)
    const alarmAt = alarm ? nextTime(wake, start) : null
    timers = [
      window.setInterval(() => void checkpoint(), 60_000),
      window.setInterval(() => {
        if (alarmAt && Date.now() >= alarmAt) void endNight({ byAlarm: true })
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

/**
 * Stops listening and saves the night (unless `discard`, e.g. cancelling
 * calibration). Returns the saved night's id, or null.
 */
export async function endNight({ byAlarm = false, discard = false } = {}): Promise<string | null> {
  timers.forEach(clearInterval)
  timers = []
  document.removeEventListener('visibilitychange', onVisibility)
  releaseAwake()
  await engine?.stop().catch(() => {})
  engine = null
  const rec = recorder
  recorder = null
  live.set(null)
  let id: string | null = null
  try {
    if (discard) await deleteLocalNight(nightId) // drop any checkpoint too
    else if (rec && rec.seconds >= 60) {
      await putNight(rec.toNight(nightId, Date.now()))
      id = nightId
      if (account.get().user) void sync().catch(() => {})
    }
    session.set((s) => ({ ...s, status: 'idle', error: null, startedAt: null, alarmAt: null, morning: byAlarm ? id : null }))
  } catch {
    // The last checkpoint (at most a minute old) is still stored and is recovered on next launch.
    session.set((s) => ({ ...s, status: 'error', error: 'Could not save the end of the night. Free up some storage; the rest is kept.', startedAt: null, alarmAt: null }))
  } finally {
    nightsChanged.set((v) => v + 1)
  }
  if (id && byAlarm) {
    playChime()
    void notifyLocal('Good morning', 'Your night report is ready.', `/#/report/${id}`, 'morning')
  }
  return id
}
