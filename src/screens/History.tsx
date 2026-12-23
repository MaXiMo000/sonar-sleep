import { useEffect, useMemo, useState } from 'react'
import { Header, Stat } from '../components/ui.tsx'
import { nightsChanged } from '../lib/api.ts'
import { allNights, type LocalNight } from '../lib/db.ts'
import { samples, showSamples } from '../lib/samples.ts'
import { SampleBanner } from '../components/SampleBanner.tsx'
import { fmtDay, fmtDur } from '../lib/format.ts'
import { insights } from '../lib/insights.ts'

function Trend({ nights }: { nights: LocalNight[] }) {
  const recent = nights.slice(0, 14).reverse()
  // Scaled to the busiest night (at least 1 per hour), and the top says what that is.
  const max = Math.max(1, ...recent.map((n) => n.summary.eventsPerHour ?? 0))
  return (
    <div className="trend" role="img" aria-label={`Breathing dips per hour over the last ${recent.length} nights, up to ${max} per hour`}>
      <span className="trend-max">{max}/h</span>
      {recent.map((n) => {
        const v = n.summary.eventsPerHour
        return (
          <a key={n.id} href={`#/report/${n.id}`} className={`bar ${v === null ? 'none' : ''}`} title={`${fmtDay(n.startedAt)}: ${v ?? '–'} dips/h`}>
            <i style={{ height: `${Math.max(4, ((v ?? 0) / max) * 100)}%` }} />
            <span>{new Date(n.startedAt).getDate()}</span>
          </a>
        )
      })}
    </div>
  )
}

/** Week-over-week change as text, e.g. "↓ 1.2 vs last week". */
function delta(now: number | null, before: number | null) {
  if (now === null || before === null) return undefined
  const d = Math.round((now - before) * 10) / 10
  return d === 0 ? 'same as last week' : `${d < 0 ? '↓' : '↑'} ${Math.abs(d)} vs last week`
}

function Insights({ nights }: { nights: LocalNight[] }) {
  const { streak, best, thisWeek, lastWeek } = useMemo(() => insights(nights), [nights])
  return (
    <div className="stats grid">
      <Stat label="Streak" value={streak} unit={streak === 1 ? 'night' : 'nights'} note={streak ? 'in a row' : 'track tonight to start one'} />
      <Stat
        label="Best night"
        value={best ? best.summary.eventsPerHour : '–'}
        unit={best ? '/h' : undefined}
        note={best ? fmtDay(best.startedAt) : 'fewest dips per hour'}
      />
      <Stat label="Dips this week" value={thisWeek.eventsPerHour ?? '–'} unit="/h" note={delta(thisWeek.eventsPerHour, lastWeek.eventsPerHour)} />
      <Stat label="Breathing this week" value={thisWeek.rate ?? '–'} unit="/min" note={delta(thisWeek.rate, lastWeek.rate)} />
    </div>
  )
}

export function History() {
  const [mine, setMine] = useState<LocalNight[] | null>(null)
  const sampleList = samples.use()
  const [pick, setPick] = useState<'mine' | 'samples'>('mine')
  const version = nightsChanged.use()
  useEffect(() => void allNights().then((n) => setMine(n.filter((x) => !x.partial))), [version])
  // Sample nights are shown instead of yours, never mixed in: a switch when you have both.
  const both = !!mine?.length && sampleList !== null
  const viewingSamples = sampleList !== null && (pick === 'samples' || mine?.length === 0)
  const nights = viewingSamples ? sampleList : mine
  return (
    <main className="screen wide history">
      <Header title="History" />
      {both && (
        <div className="segmented" role="tablist" aria-label="Which nights">
          <button role="tab" aria-selected={!viewingSamples} onClick={() => setPick('mine')}>Your nights</button>
          <button role="tab" aria-selected={viewingSamples} onClick={() => setPick('samples')}>Sample nights</button>
        </div>
      )}
      {viewingSamples && <SampleBanner />}
      {viewingSamples && !nights?.length && <p className="muted" role="status">Making sample nights…</p>}
      {!viewingSamples && nights?.length === 0 && (
        <div className="empty">
          <p className="display">No nights yet.</p>
          <p className="muted">Start your first night from the Tonight tab, or look around three weeks of sample nights first.</p>
          <div className="actions">
            <button className="btn primary" onClick={showSamples}>See sample nights</button>
            <a className="btn" href="#/tonight">Go to Tonight</a>
          </div>
        </div>
      )}
      {!!nights?.length && (
        <>
          <Insights nights={nights} />
          <section className="card">
            <h2>Dips per hour</h2>
            <Trend nights={nights} />
          </section>
          <ul className="night-list">
            {nights.map((n) => (
              <li key={n.id}>
                <a href={`#/report/${n.id}`} className="night-row">
                  <div>
                    <b>{fmtDay(n.startedAt)}</b>
                    <span className="muted">
                      {fmtDur(n.summary.tracked)} · {n.summary.rate ? `${n.summary.rate.avg}/min` : 'no rate'}
                    </span>
                  </div>
                  <span className="chip">{n.summary.eventsPerHour ?? '–'} dips/h</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
