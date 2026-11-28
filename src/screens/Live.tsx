import { useState } from 'react'
import { LiveWave } from '../components/LiveWave.tsx'
import { Scope } from '../components/Scope.tsx'
import { go, Header, Notice, Stat } from '../components/ui.tsx'
import { loadSettings, saveSettings } from '../lib/db.ts'
import { endNight, session, setGain, startNight } from '../session.ts'

function status(s: ReturnType<typeof session.get>['sample']) {
  if (!s) return { tone: 'info' as const, text: 'Warming up the sonar…' }
  if (s.echo < 2e-4) return { tone: 'warn' as const, text: 'Can’t hear the chirp. Turn the volume up and switch off silent mode.' }
  if (s.moving) return { tone: 'info' as const, text: 'Movement detected. Settle in and keep still for a moment.' }
  if (s.tracked < 0 || s.mm === null) return { tone: 'info' as const, text: 'Searching… lie still, facing the phone.' }
  if (s.quality < 0.5) return { tone: 'info' as const, text: 'Found you. Locking onto your breathing…' }
  return { tone: 'ok' as const, text: 'Locked on. You can sleep now.' }
}

export function Live() {
  const { status: st, sample: s, error, mpb } = session.use()
  const [gain, setG] = useState(() => loadSettings().gain)
  const msg = status(s)
  if (st !== 'running')
    return (
      <main className="screen">
        <Header title="Calibrate" back="#/tonight" />
        <p className="muted">Place the phone 0.5–1 m away, facing your chest, then start the sonar to see it find your breathing.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn primary wide" onClick={() => void startNight()} disabled={st === 'starting'}>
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
            setG(g)
            setGain(g)
            saveSettings({ ...loadSettings(), gain: g })
          }}
        />
      </label>
      <div className="actions">
        <button className="btn ghost" onClick={() => void endNight().then(() => go('#/tonight'))}>Cancel</button>
        <a className="btn primary" href="#/night">Sleep now</a>
      </div>
    </main>
  )
}
