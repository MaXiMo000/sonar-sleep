import { useEffect, useMemo, useState } from 'react'
import { Header, Stat } from '../components/ui.tsx'
import { nightsChanged } from '../lib/api.ts'
import { allNights, type LocalNight } from '../lib/db.ts'
import { fmtDay, fmtDur } from '../lib/format.ts'
import { insights } from '../lib/insights.ts'

function Trend({ nights }: { nights: LocalNight[] }) {
  const recent = nights.slice(0, 14).reverse()
  const max = Math.max(10, ...recent.map((n) => n.summary.eventsPerHour ?? 0))
  return (
    <div className="trend" role="img" aria-label="Breathing dips per hour over recent nights">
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
  const [nights, setNights] = useState<LocalNight[] | null>(null)
  const version = nightsChanged.use()
  useEffect(() => void allNights().then((n) => setNights(n.filter((x) => !x.partial))), [version])
  return (
    <main className="screen">
      <Header title="History" />
      {nights?.length === 0 && (
        <div className="empty">
          <p className="display">No nights yet.</p>
          <p className="muted">Start your first night from the Tonight tab. Your reports appear here every morning.</p>
          <a className="btn primary" href="#/tonight">Go to Tonight</a>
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
