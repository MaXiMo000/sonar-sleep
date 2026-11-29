import { useEffect, useRef, useState } from 'react'
import { downloadJson } from '../lib/download.ts'
import { live, session, sonarLevels } from '../session.ts'
import type { Sample } from '../sonar/dsp.ts'

const KEEP_S = 60
const db = (v: number) => (v > 0 ? Math.round(20 * Math.log10(v)) : -Infinity)

type Row = Pick<Sample, 't' | 'mm' | 'rate' | 'quality' | 'echo' | 'noise' | 'glitches' | 'moving' | 'tracked' | 'distance'>

/**
 * What the sonar hears on this phone: echo and background levels, audio
 * glitches, the mic processing the browser applied, and loudness across the
 * band. "Save report" writes the last minute of numbers (no audio) to a file.
 */
export function SignalDetails() {
  const { sonar } = session.use()
  const rows = useRef<Row[]>([])
  const [, tick] = useState(0)
  useEffect(() => {
    const off = live.subscribe(() => {
      const s = live.get()
      if (!s) return
      const { t, mm, rate, quality, echo, noise, glitches, moving, tracked, distance } = s
      rows.current.push({ t, mm, rate, quality, echo, noise, glitches, moving, tracked, distance })
      while (rows.current.length && rows.current[0].t < t - KEEP_S) rows.current.shift()
    })
    const timer = setInterval(() => tick((v) => v + 1), 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])
  const last = rows.current[rows.current.length - 1]
  const first = rows.current[0]
  const span = last && first ? Math.max(1, last.t - first.t) : 1
  const glitchesPerMin = last && first ? Math.round(((last.glitches - first.glitches) / span) * 60) : 0
  const levels = sonarLevels()
  // The browser may ignore our request to turn these off; any left on can hide the echo.
  const micOn = sonar
    ? (['echoCancellation', 'noiseSuppression', 'autoGainControl'] as const).filter((k) => sonar.mic[k] && sonar.mic[k] !== 'none')
      .map((k) => ({ echoCancellation: 'Echo cancelling', noiseSuppression: 'Noise suppression', autoGainControl: 'Auto gain' })[k])
    : []
  const top = Math.max(-90, ...levels.map((l) => l.db))
  const save = () =>
    downloadJson(`sonar-diagnostic-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.json`, {
      app: 'sonar-sleep',
      when: new Date().toISOString(),
      device: navigator.userAgent,
      sonar,
      levels,
      samples: rows.current,
    })

  return (
    <details className="card details">
      <summary>Signal details</summary>
      {!last || !sonar ? (
        <p className="muted">Waiting for the sonar…</p>
      ) : (
        <>
          <dl className="readout">
            <dt>Band</dt>
            <dd>{sonar.f0 / 1000}–{sonar.f1 / 1000} kHz</dd>
            <dt>Audio rate</dt>
            <dd>{sonar.sampleRate / 1000} kHz</dd>
            <dt>Echo level</dt>
            <dd>{db(last.echo)} dB</dd>
            <dt>Background</dt>
            <dd>{db(last.noise)} dB</dd>
            <dt>Echo above background</dt>
            <dd className={db(last.echo) - db(last.noise) < 20 ? 'bad' : ''}>{db(last.echo) - db(last.noise)} dB</dd>
            <dt>Audio glitches</dt>
            <dd className={glitchesPerMin > 10 ? 'bad' : ''}>{last.glitches} total · {glitchesPerMin}/min</dd>
            <dt>Mic processing</dt>
            <dd className={micOn.length ? 'bad' : ''}>{micOn.length ? `${micOn.join(', ')} on` : 'Off'}</dd>
          </dl>
          {levels.length > 0 && (
            <>
          <div className="levels" role="img" aria-label="Received loudness per kilohertz">
            {levels.map((l) => (
              <div key={l.hz} className={l.hz >= sonar.f0 && l.hz < sonar.f1 ? 'in-band' : ''}>
                <i style={{ height: `${Math.max(4, 100 - (top - l.db) * 2)}%` }} />
                <span>{l.hz / 1000}</span>
              </div>
            ))}
          </div>
          <p className="muted">Loudness the mic receives per kHz. Highlighted bars are the sonar band; if they are much lower than their neighbours, try the other band.</p>
            </>
          )}
          <button className="btn ghost wide" onClick={save}>Save diagnostic report</button>
        </>
      )}
    </details>
  )
}
