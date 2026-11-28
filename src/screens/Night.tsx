import { useEffect, useRef, useState } from 'react'
import { go, HoldButton } from '../components/ui.tsx'
import { fmtClock } from '../lib/format.ts'
import { endNight, onSample, session } from '../session.ts'

/** Near-black bedside screen: a dim clock and an orb that breathes with you. */
export function Night() {
  const { status, sample, alarmAt, morning } = session.use()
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
    return onSample((s) => {
      if (s.mm === null || !orb.current) return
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
        {sample?.rate ? `${Math.round(sample.rate)} breaths/min` : 'Listening'}
        {alarmAt ? ` · alarm ${fmtClock(alarmAt)}` : ''}
      </p>
      <div className="night-controls" onClick={(e) => e.stopPropagation()}>
        <HoldButton onDone={() => void endNight().then((id) => go(id ? `#/report/${id}` : '#/tonight'))}>Hold to end night</HoldButton>
        <a className="btn ghost" href="#/live">Signal check</a>
      </div>
    </main>
  )
}
