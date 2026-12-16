// The night in progress: owns the audio engine, the recorder, the wake lock,
// checkpoints to IndexedDB, the watchdog that restarts a stalled sonar, and
// the wake alarm.
import { account, nightsChanged, sync } from './lib/api.ts'
import { deleteLocalNight, putNight } from './lib/db.ts'
import { notifyLocal } from './lib/notify.ts'
import { settings, updateSettings } from './lib/settings.ts'
import { createStore } from './lib/store.ts'
import { keepAwake } from './lib/wakeLock.ts'
import { Watchdog, type SonarHealth } from './lib/watchdog.ts'
import { metersPerBin, type Sample } from './sonar/dsp.ts'
import { playChime, startEngine, type Engine, type SonarBand } from './sonar/engine.ts'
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
  /** Metres per range bin for the running band. */
  mpb: number
  /** What the running sonar is using, for the signal details panel. */
  sonar: { sampleRate: number; f0: number; f1: number; mic: Engine['mic'] } | null
  /** Whether the running sonar is producing samples. */
  health: SonarHealth
  /** False when the browser won't keep the screen on, which can pause the sonar. */
  screenOn: boolean
}>({ status: 'idle', error: null, startedAt: null, alarmAt: null, morning: null, mpb: 0.043, sonar: null, health: 'ok', screenOn: true })

/** Latest tracker sample (~9 per second). Only live views subscribe to it. */
export const live = createStore<Sample | null>(null)

let engine: Engine | null = null
let recorder: Recorder | null = null
let nightId = ''
let timers: number[] = []
let releaseAwake = () => {}
let watchdog: Watchdog | null = null
let restarting = false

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

/** The account a night recorded now belongs to (none when signed out). */
const owner = () => account.get().user?.id

async function checkpoint() {
  if (!recorder) return
  await putNight({ ...recorder.toNight(nightId, Date.now(), false), owner: owner(), partial: true })
}

/** Starts the sonar with the current settings and publishes what it is using. */
async function openSonar() {
  const night = nightId
  const { gain, band } = settings.get()
  const started = await startEngine((sample) => {
    const now = Date.now()
    recorder?.add(now, sample)
    live.set(sample)
    watchdog?.sample(now)
    if (session.get().health !== 'ok') session.set((s) => ({ ...s, health: 'ok', error: null }))
  }, { gain, band })
  // The night may have ended, or another begun, while the microphone was opening.
  if (!recorder || nightId !== night) {
    await started.stop().catch(() => {})
    return
  }
  engine = started
  const b = started.band
  session.set((s) => ({ ...s, mpb: metersPerBin(b), sonar: { sampleRate: b.sampleRate, f0: b.f0, f1: b.f1, mic: started.mic } }))
}

/** Received loudness per 1 kHz band from the running sonar (empty when stopped). */
export const sonarLevels = () => engine?.levels() ?? []

/** Replaces the sonar with a fresh one; the night's recording carries on. */
export async function restartSonar() {
  if (restarting || session.get().status !== 'running') return
  restarting = true
  live.set(null)
  try {
    await engine?.stop().catch(() => {})
    engine = null
    await openSonar()
  } catch (e) {
    session.set((s) => ({ ...s, error: e instanceof Error ? e.message : 'Could not restart the sonar' }))
  } finally {
    restarting = false
  }
}

/** Switches the sonar band while calibrating; the night's recording carries on. */
export async function switchBand(band: SonarBand) {
  updateSettings({ band })
  await restartSonar()
}

/** Every few seconds of a night: restarts a silent sonar, and tells the sleeper when it stays silent. */
function watch() {
  if (!watchdog) return
  const { health, restart } = watchdog.check(Date.now())
  const was = session.get().health
  // Don't keep showing a breathing rate that is no longer measured.
  if (health !== 'ok' && live.get()) live.set(null)
  if (health !== was) session.set((s) => ({ ...s, health }))
  if (health === 'stopped' && was !== 'stopped')
    void notifyLocal('Sonar stopped', 'Tracking has paused. Open Sonar Sleep and tap Restart sonar.', '/#/night', 'paused')
  if (restart) void restartSonar()
}

export async function startNight() {
  if (session.get().status === 'running' || session.get().status === 'starting') return
  const { alarm, wake } = settings.get()
  session.set((s) => ({ ...s, status: 'starting', error: null, morning: null }))
  try {
    const start = Date.now()
    recorder = new Recorder(start)
    nightId = crypto.randomUUID()
    await openSonar()
    watchdog = new Watchdog(Date.now())
    releaseAwake = keepAwake((screenOn) => session.set((s) => ({ ...s, screenOn })))
    document.addEventListener('visibilitychange', onVisibility)
    const alarmAt = alarm ? nextTime(wake, start) : null
    timers = [
      window.setInterval(() => void checkpoint(), 60_000),
      window.setInterval(() => {
        if (alarmAt && Date.now() >= alarmAt) void endNight({ byAlarm: true })
        else watch()
      }, 5_000),
    ]
    session.set((s) => ({ ...s, status: 'running', startedAt: start, alarmAt }))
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
  watchdog = null
  document.removeEventListener('visibilitychange', onVisibility)
  releaseAwake()
  session.set((s) => ({ ...s, health: 'ok', screenOn: true }))
  await engine?.stop().catch(() => {})
  engine = null
  const rec = recorder
  recorder = null
  live.set(null)
  let id: string | null = null
  try {
    if (discard) await deleteLocalNight(nightId) // drop any checkpoint too
    else if (rec && rec.seconds >= 60) {
      await putNight({ ...rec.toNight(nightId, Date.now()), owner: owner() })
      id = nightId
      if (account.get().user) void sync().catch(() => {})
    }
    session.set((s) => ({ ...s, status: 'idle', error: null, startedAt: null, alarmAt: null, morning: byAlarm ? id : null, sonar: null }))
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
