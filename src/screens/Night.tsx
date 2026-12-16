import { useEffect, useRef, useState } from 'react'
import { go, HoldButton } from '../components/ui.tsx'
import { fmtClock } from '../lib/format.ts'
import { endNight, live, restartSonar, session } from '../session.ts'

/** Breathing rate line; the only part of night mode that re-renders per sample. */
function LiveRate() {
  const rate = live.use()?.rate
  return <>{rate ? `${Math.round(rate)} breaths/min` : 'Listening'}</>
}

/** Near-black bedside screen: a dim clock and an orb that breathes with you. */
export function Night() {
  const { status, alarmAt, morning, health, screenOn, error } = session.use()
  const [now, setNow] = useState(Date.now())
  const [awake, setAwake] = useState(false)
  const orb = useRef<HTMLDivElement>(null)
  const hide = useRef(0)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    let peak = 3
    return live.subscribe(() => {
      const s = live.get()
      if (!s || s.mm === null || !orb.current) return
      peak = Math.max(2, peak * 0.999, Math.abs(s.mm))
      orb.current.style.transform = `scale(${1 + 0.18 * (s.mm / peak)})`
    })
  }, [])
  const wake = () => {
    setAwake(true)
    clearTimeout(hide.current)
    hide.current = window.setTimeout(() => setAwake(false), 6000)
  }
  if (morning)
    return (
      <main className="night morning">
        <p className="eyebrow">{fmtClock(now)}</p>
        <h1 className="display">Good morning.</h1>
        <button className="btn primary" onClick={() => { session.set((s) => ({ ...s, morning: null })); go(`#/report/${morning}`) }}>
          See your night
        </button>
      </main>
    )
  if (status !== 'running')
    return (
      <main className="night">
        <p className="night-clock">{fmtClock(now)}</p>
        <a className="btn ghost" href="#/tonight">Back</a>
      </main>
    )
  return (
    <main className={`night ${awake ? 'awake' : ''}`} onClick={wake}>
      <p className="night-clock">{fmtClock(now)}</p>
      <div className="orb-wrap" aria-hidden="true">
        <div className="orb" ref={orb} />
      </div>
      <p className="night-status" role="status">
        {health === 'ok' ? <LiveRate /> : health === 'recovering' ? 'Reconnecting the sonar…' : 'Sonar stopped'}
        {alarmAt ? ` · alarm ${fmtClock(alarmAt)}` : ''}
      </p>
      {health === 'stopped' ? (
        <div className="night-alert" role="alert" onClick={(e) => e.stopPropagation()}>
          <p>{error ?? 'The sonar stopped listening. Check the volume is up and silent mode is off.'}</p>
          <button className="btn" onClick={() => void restartSonar()}>Restart sonar</button>
        </div>
      ) : (
        !screenOn && <p className="night-alert">This browser can’t keep the screen on. Turn off auto-lock for tonight so the sonar keeps listening.</p>
      )}
      <div className="night-controls" onClick={(e) => e.stopPropagation()}>
        <HoldButton onDone={() => void endNight().then((id) => go(id ? `#/report/${id}` : '#/tonight'))}>Hold to end night</HoldButton>
        <a className="btn ghost" href="#/live">Signal check</a>
      </div>
    </main>
  )
}
