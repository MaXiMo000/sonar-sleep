import { useEffect, useRef, useState, type ReactNode } from 'react'

export const go = (hash: string) => {
  location.hash = hash
}

export function Header({ title, back, children }: { title: string; back?: string; children?: ReactNode }) {
  return (
    <header className="screen-head">
      {back && (
        <a className="icon-btn" href={back} aria-label="Back">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </a>
      )}
      <h1>{title}</h1>
      <div className="head-extra">{children}</div>
    </header>
  )
}

export function Stat({ label, value, unit, note, tone }: { label: string; value: ReactNode; unit?: string; note?: string; tone?: string }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      {note && <span className="stat-note">{note}</span>}
    </div>
  )
}

/** Press and hold to confirm, so a sleepy tap never ends the night. */
export function HoldButton({ onDone, children, ms = 1200 }: { onDone: () => void; children: ReactNode; ms?: number }) {
  const [p, setP] = useState(0)
  const timer = useRef(0)
  const start = useRef(0)
  const stop = () => {
    cancelAnimationFrame(timer.current)
    setP(0)
  }
  const begin = () => {
    start.current = performance.now()
    const tick = () => {
      const v = Math.min(1, (performance.now() - start.current) / ms)
      setP(v)
      if (v >= 1) {
        onDone()
        return
      }
      timer.current = requestAnimationFrame(tick)
    }
    timer.current = requestAnimationFrame(tick)
  }
  useEffect(() => stop, [])
  return (
    <button
      className="btn hold"
      style={{ ['--p' as string]: p }}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={(e) => e.key === 'Enter' && onDone()}
    >
      <span>{children}</span>
    </button>
  )
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  return <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>
}
