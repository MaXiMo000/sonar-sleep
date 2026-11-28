import { useEffect, useRef, useState } from 'react'
import { go, Header, Notice, Stat, Toggle } from '../components/ui.tsx'
import { settings } from '../lib/settings.ts'
import { keepAwake } from '../lib/wakeLock.ts'
import { session } from '../session.ts'
import { cycleSeconds, followScore, guide, PATTERNS, type Pattern, type Phase } from '../sonar/breath.ts'
import { startEngine, type Engine } from '../sonar/engine.ts'

const DURATIONS = [2, 5]
const PHASE_TEXT: Record<Phase, string> = { in: 'Breathe in', hold: 'Hold', out: 'Breathe out', rest: 'Hold' }
const REACTION_S = 2 // allowed delay between the guide and the chest

type Result = { score: number | null; cycles: number; pattern: Pattern }

function verdict(score: number) {
  return score >= 80 ? 'In sync' : score >= 60 ? 'Close' : 'Keep practising'
}

/** Guided breathing. With sonar on, a ring shows your real breathing and you get a follow score. */
export function Breathe() {
  const nightRunning = session.use().status === 'running'
  const [pattern, setPattern] = useState(PATTERNS[0])
  const [minutes, setMinutes] = useState(2)
  const [useSonar, setUseSonar] = useState(true)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [phase, setPhase] = useState<Phase>('in')
  const [left, setLeft] = useState(0)
  const [live, setLive] = useState<number | null>(null)
  const [sonarNote, setSonarNote] = useState<string | null>(null)
  const [sonarOn, setSonarOn] = useState(false)
  const guideOrb = useRef<HTMLDivElement>(null)
  const userRing = useRef<HTMLDivElement>(null)
  const stopRef = useRef<() => void>(() => {})

  useEffect(() => () => stopRef.current(), [])

  const start = async () => {
    setResult(null)
    setLive(null)
    setSonarNote(null)
    setSonarOn(false)
    const measured: number[] = []
    const target: number[] = []
    const t0 = performance.now()
    const elapsed = () => (performance.now() - t0) / 1000
    let engine: Engine | null = null
    let peak = 2
    if (useSonar && !nightRunning) {
      try {
        engine = await startEngine((s) => {
          if (s.mm === null) return
          measured.push(s.mm)
          target.push(guide(pattern, elapsed()).level)
          peak = Math.max(1.5, peak * 0.998, Math.abs(s.mm))
          if (userRing.current) userRing.current.style.transform = `scale(${0.55 + 0.45 * (0.5 + s.mm / (2 * peak))})`
        }, settings.get().gain)
        setSonarOn(true)
        setSonarNote('Finding your breathing… keep still, facing the phone.')
      } catch (e) {
        setSonarNote(`${e instanceof Error ? e.message : 'Sonar unavailable'} Continuing without it.`)
      }
    }
    const release = keepAwake()
    const total = minutes * 60
    // Samples arrive at the tracker rate (~9/s); estimate it for the reaction window.
    const maxLag = () => Math.round((REACTION_S * measured.length) / Math.max(1, elapsed()))
    let raf = 0
    let lastScore = 0
    let lastPhase: Phase | null = null
    const tick = () => {
      const t = elapsed()
      if (t >= total) return finish()
      const g = guide(pattern, t)
      if (guideOrb.current) guideOrb.current.style.transform = `scale(${0.55 + 0.45 * g.level})`
      if (g.phase !== lastPhase) setPhase((lastPhase = g.phase))
      setLeft(Math.ceil(g.left))
      if (t - lastScore > 5) {
        lastScore = t
        const n = Math.round(30 * (measured.length / Math.max(1, t)))
        const sc = followScore(measured.slice(-n), target.slice(-n), maxLag())
        if (sc !== null) { setLive(sc); setSonarNote(null) }
      }
      raf = requestAnimationFrame(tick)
    }
    const finish = () => {
      stopRef.current()
      setResult({ score: followScore(measured, target, maxLag()), cycles: Math.floor(Math.min(elapsed(), total) / cycleSeconds(pattern)), pattern })
    }
    stopRef.current = () => {
      cancelAnimationFrame(raf)
      release()
      void engine?.stop()
      engine = null
      stopRef.current = () => {}
      setRunning(false)
    }
    setRunning(true)
    raf = requestAnimationFrame(tick)
  }

  if (result)
    return (
      <main className="screen breathe">
        <Header title="Nicely done" />
        <section className="hero-metric good">
          <p className="eyebrow">{result.pattern.name} · {result.cycles} breaths guided</p>
          {result.score !== null ? (
            <>
              <p className="metric">{result.score}<small>%</small></p>
              <span className="chip good">{verdict(result.score)}</span>
              <p className="muted">How closely your chest followed the guide, measured by sonar.</p>
            </>
          ) : (
            <p className="muted">No sonar score this time. Keep the phone 0.5–1 m away, facing your chest, to get one.</p>
          )}
        </section>
        <div className="actions">
          <button className="btn primary" onClick={() => void start()}>Again</button>
          <button className="btn ghost" onClick={() => go('#/tonight')}>Done</button>
        </div>
      </main>
    )

  if (running)
    return (
      <main className="screen breathe running">
        <div className="breath-stage" aria-hidden="true">
          <div className="breath-guide" ref={guideOrb} />
          {sonarOn && <div className="breath-user" ref={userRing} />}
        </div>
        <p className="breath-phase" role="status" aria-live="polite">
          {PHASE_TEXT[phase]}
          <span>{left}</span>
        </p>
        {sonarNote && <p className="muted center">{sonarNote}</p>}
        {live !== null && <Stat label="Following the guide" value={live} unit="%" />}
        <button className="btn ghost" onClick={() => stopRef.current()}>Stop</button>
      </main>
    )

  return (
    <main className="screen breathe">
      <Header title="Breathe" />
      <p className="muted">A few minutes of slow breathing before bed. With sonar on, a ring shows your real breathing so you can match the guide.</p>
      <section className="card">
        <h2>Pattern</h2>
        <div className="choices" role="radiogroup" aria-label="Breathing pattern">
          {PATTERNS.map((p) => (
            <button key={p.id} role="radio" aria-checked={p.id === pattern.id} className="choice" onClick={() => setPattern(p)}>
              <b>{p.name}</b>
              <span>{p.about}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>Length</h2>
        <div className="segmented" role="radiogroup" aria-label="Session length">
          {DURATIONS.map((m) => (
            <button key={m} role="radio" aria-checked={m === minutes} onClick={() => setMinutes(m)}>
              {m} min
            </button>
          ))}
        </div>
        <Toggle label="Follow my breathing with sonar" checked={useSonar && !nightRunning} disabled={nightRunning} onChange={setUseSonar} />
        {nightRunning && <Notice>The night sonar is running, so this session is guide-only.</Notice>}
      </section>
      <button className="btn primary wide" onClick={() => void start()}>Start</button>
    </main>
  )
}
