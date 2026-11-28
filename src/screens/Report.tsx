import { useEffect, useMemo, useState } from 'react'
import { Ridgeline } from '../components/Ridgeline.tsx'
import { Timeline } from '../components/Timeline.tsx'
import { go, Header, Notice, Stat } from '../components/ui.tsx'
import { removeNight } from '../lib/api.ts'
import { getNight, type LocalNight } from '../lib/db.ts'
import { downloadJson } from '../lib/download.ts'
import { sharePoster } from '../lib/poster.ts'
import { fmtClock, fmtDay, fmtDur, fmtSec } from '../lib/format.ts'
import { decodeWave, severity, WAVE_FS, type NightEvent } from '../sonar/night.ts'
import { theme, useCanvas } from '../components/canvas.ts'

function Snippet({ wave, e }: { wave: Float32Array; e: NightEvent }) {
  const pad = 30 * WAVE_FS
  const a = Math.max(0, Math.round(e.t * WAVE_FS) - pad)
  const b = Math.min(wave.length, Math.round((e.t + e.dur) * WAVE_FS) + pad)
  const ref = useCanvas((ctx, w, h) => {
    const seg = wave.subarray(a, b)
    let peak = 1
    for (const v of seg) if (Number.isFinite(v)) peak = Math.max(peak, Math.abs(v))
    const x = (i: number) => (i / (seg.length - 1)) * w
    const y = (v: number) => h / 2 - (v / peak) * (h / 2 - 4)
    const { warn, accent } = theme()
    ctx.fillStyle = warn + '26'
    ctx.fillRect(x(Math.round(e.t * WAVE_FS) - a), 0, x(e.dur * WAVE_FS), h)
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.6
    ctx.beginPath()
    seg.forEach((v, i) => (Number.isFinite(v) ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), h / 2)))
    ctx.stroke()
  }, [wave, e])
  return <canvas ref={ref} className="snippet" role="img" aria-label={`Breathing around the event at ${fmtSec(e.t)}`} />
}

export function Report({ id }: { id: string }) {
  const [night, setNight] = useState<LocalNight | null | undefined>(undefined)
  const [open, setOpen] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  useEffect(() => void getNight(id).then((n) => setNight(n ?? null)), [id])
  const wave = useMemo(() => (night ? decodeWave(night.wave) : new Float32Array()), [night])
  if (night === undefined) return <main className="screen"><Header title="Report" back="#/history" /></main>
  if (night === null)
    return (
      <main className="screen">
        <Header title="Report" back="#/history" />
        <Notice>That night isn’t on this device.</Notice>
      </main>
    )
  const s = night.summary
  const sev = severity(s.eventsPerHour)
  const start = new Date(night.startedAt).getTime()
  const minutes = Math.ceil(wave.length / WAVE_FS / 60)
  const pauses = s.events.filter((e) => e.kind === 'pause').length
  const exportJson = () => downloadJson(`sonar-sleep-${night.startedAt.slice(0, 10)}.json`, night)
  return (
    <main className="screen report">
      <Header title={fmtDay(night.startedAt)} back="#/history" />

      <section className={`hero-metric ${sev.tone}`}>
        <p className="muted">{fmtClock(night.startedAt)} → {fmtClock(night.endedAt)}</p>
        <p className="eyebrow">Breathing events per hour</p>
        <p className="metric">{s.eventsPerHour ?? '–'}</p>
        <span className={`chip ${sev.tone}`}>{sev.label}</span>
        <p className="muted">
          {s.events.length} events ({pauses} pauses, {s.events.length - pauses} shallow) in {fmtDur(s.tracked)} of tracked sleep. Under 5 per hour is typical for adults.
        </p>
      </section>

      <div className="stats grid">
        <Stat label="Avg breathing" value={s.rate?.avg ?? '–'} unit="/min" note={s.rate ? `range ${s.rate.min}–${s.rate.max}` : 'not measured'} />
        <Stat label="Longest event" value={s.longest ? fmtSec(s.longest) : '–'} tone={s.longest >= 30 ? 'warn' : ''} />
        <Stat label="Restless" value={s.restless} unit="min" />
        <Stat label="Tracked" value={fmtDur(s.tracked)} />
      </div>

      <section className="card">
        <h2>Through the night</h2>
        <Timeline summary={s} moves={night.moves} startedAt={night.startedAt} minutes={minutes} />
        <p className="legend">
          <span className="k rate" />breathing rate <span className="k event" />event <span className="k move" />movement <span className="k gap" />not measured
        </p>
      </section>

      <section className="card">
        <h2>Breathing depth</h2>
        <p className="muted">One ridge per 10 minutes, top to bottom through the night. Dips in amber are breathing events.</p>
        <Ridgeline wave={wave} events={s.events} startedAt={night.startedAt} />
      </section>

      {s.events.length > 0 && (
        <section className="card">
          <h2>Events</h2>
          <ul className="events">
            {s.events.map((e, i) => (
              <li key={i}>
                <button className="event-row" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                  <span className={`dot ${e.kind}`} />
                  <span>{fmtClock(start + e.t * 1000)}</span>
                  <span>{e.kind === 'pause' ? 'Breathing pause' : 'Shallow breathing'}</span>
                  <b>{fmtSec(e.dur)}</b>
                </button>
                {open === i && <Snippet wave={wave} e={e} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Notice>
        Sonar Sleep is a screening aid, not a medical device or diagnosis. If you snore loudly, wake up gasping, or feel tired during the day, show this report to a doctor and ask about a sleep study.
      </Notice>

      {actionError && <Notice tone="error">{actionError}</Notice>}
      <div className="actions no-print">
        <button className="btn primary" onClick={() => sharePoster(night).catch((e: unknown) => setActionError(e instanceof Error ? e.message : 'Could not share'))}>
          Share night
        </button>
        <button className="btn" onClick={() => window.print()}>Print for your doctor</button>
        <button className="btn ghost" onClick={exportJson}>Export data</button>
        <button
          className="btn danger"
          onClick={() => {
            if (!confirm('Delete this night from all your devices? This can’t be undone.')) return
            setActionError(null)
            removeNight(night.id).then(
              () => go('#/history'),
              (e: unknown) => setActionError(`Not deleted: ${e instanceof Error ? e.message : 'something went wrong'}. Try again when online.`),
            )
          }}
        >
          Delete
        </button>
      </div>
    </main>
  )
}
