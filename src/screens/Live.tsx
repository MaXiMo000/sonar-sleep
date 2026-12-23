import { useEffect, useRef, useState } from 'react'
import { LiveWave } from '../components/LiveWave.tsx'
import { Scope } from '../components/Scope.tsx'
import { SignalDetails } from '../components/SignalDetails.tsx'
import { go, Header, Notice, Stat } from '../components/ui.tsx'
import { assessDevice, deviceFacts, type Check } from '../lib/deviceCheck.ts'
import { settings, updateSettings } from '../lib/settings.ts'
import { endNight, live, restartSonar, session, setGain, startNight, switchBand } from '../session.ts'
import type { Sample } from '../sonar/dsp.ts'

type Status = 'warming' | 'quiet' | 'moving' | 'searching' | 'locking' | 'locked'
const STATUS: Record<Status, { tone: 'info' | 'warn' | 'ok'; text: string }> = {
  warming: { tone: 'info', text: 'Warming up the sonar…' },
  quiet: { tone: 'warn', text: 'Can’t hear the chirp. Turn the volume up, switch off silent mode, or try the Strong band below.' },
  moving: { tone: 'info', text: 'Movement detected. Settle in and keep still for a moment.' },
  searching: { tone: 'info', text: 'Searching… lie still, facing the phone.' },
  locking: { tone: 'info', text: 'Found you. Locking onto your breathing…' },
  locked: { tone: 'ok', text: 'Locked on. You can sleep now.' },
}

/** Raw status for one sample. Once locked, it stays locked until confidence clearly drops. */
function classify(s: Sample | null, wasLocked: boolean): Status {
  if (!s) return 'warming'
  if (s.echo < 4 * s.noise) return 'quiet' // under ~12 dB above background
  if (s.moving) return 'moving'
  if (s.tracked < 0 || s.mm === null) return 'searching'
  return s.quality >= (wasLocked ? 0.35 : 0.5) ? 'locked' : 'locking'
}

/** Shows a new status only after it has held for 2 s, so the message doesn't flicker. */
function useSteadyStatus(s: Sample | null): Status {
  const shown = useRef<Status>('warming')
  const pending = useRef<{ status: Status; since: number } | null>(null)
  const next = classify(s, shown.current === 'locked')
  const now = performance.now()
  if (next === shown.current) pending.current = null
  else if (pending.current?.status !== next) pending.current = { status: next, since: now }
  else if (now - pending.current.since >= 2000) {
    shown.current = next
    pending.current = null
  }
  return shown.current
}

export function Live() {
  const { status: st, error, mpb, health } = session.use()
  const s = live.use()
  const { gain, band } = settings.use()
  const steady = STATUS[useSteadyStatus(s)]
  const [checks, setChecks] = useState<Check[] | null>(null)
  useEffect(() => {
    if (st !== 'running') void deviceFacts().then((f) => setChecks(assessDevice(f)))
  }, [st])
  const msg =
    health === 'ok' ? steady :
    health === 'recovering' ? { tone: 'info', text: 'Reconnecting the sonar…' } :
    { tone: 'warn', text: error ?? 'The sonar stopped listening. Check the volume is up and silent mode is off, then restart it.' }
  if (st !== 'running')
    return (
      <main className="screen">
        <Header title="Calibrate" back="#/tonight" />
        <p className="muted">
          It needs this phone’s speaker and microphone, the volume up, and you 0.5–1 m away, facing it. The sonar then shows where it finds
          you and how your chest moves.
        </p>
        <section className="card checklist" aria-label="This device">
          <h2>This device</h2>
          {checks ? (
            <ul>
              {checks.map((c) => (
                <li key={c.text} className={c.level}>
                  <b>{c.text}</b>
                  {c.fix && <span>{c.fix}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Checking…</p>
          )}
        </section>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn primary wide" onClick={() => void startNight()} disabled={st === 'starting' || !!checks?.some((c) => c.level === 'bad')}>
          {st === 'starting' ? 'Starting…' : 'Start sonar'}
        </button>
      </main>
    )
  return (
    <main className="screen live">
      <Header title="Finding your breath" />
      <div className={`status-line ${msg.tone}`} role="status" aria-live="polite">
        <i aria-hidden="true" />
        {msg.text}
      </div>
      {health === 'stopped' && <button className="btn primary wide" onClick={() => void restartSonar()}>Restart sonar</button>}
      <Scope metersPerBin={mpb} />
      <LiveWave />
      <div className="stats">
        <Stat label="Distance" value={s?.distance != null ? s.distance.toFixed(2) : '–'} unit="m" />
        <Stat label="Breathing" value={s?.rate != null ? Math.round(s.rate) : '–'} unit="/min" />
        <Stat label="Signal" value={`${Math.round((s?.quality ?? 0) * 100)}`} unit="%" />
      </div>
      <label className="field slider">
        <span>Chirp volume</span>
        <input
          type="range"
          min="0.1"
          max="1"
          step="0.05"
          value={gain}
          onChange={(e) => {
            const g = Number(e.target.value)
            setGain(g)
            updateSettings({ gain: g })
          }}
        />
      </label>
      <div className="field">
        <span>Sonar band</span>
        <div className="segmented" role="radiogroup" aria-label="Sonar band">
          <button role="radio" aria-checked={band === 'silent'} onClick={() => void switchBand('silent')}>Silent · 18–22 kHz</button>
          <button role="radio" aria-checked={band === 'strong'} onClick={() => void switchBand('strong')}>Strong · 16–20 kHz</button>
        </div>
        <span className="hint">Strong works better on many phones. Some people under 25 can faintly hear it.</span>
      </div>
      <SignalDetails />
      <div className="actions">
        <button className="btn ghost" onClick={() => void endNight({ discard: true }).then(() => go('#/tonight'))}>Cancel</button>
        <a className="btn primary" href="#/night">Sleep now</a>
      </div>
    </main>
  )
}
