import { useEffect, useState } from 'react'
import { account, nightsChanged } from '../lib/api.ts'
import { allNights, loadSettings, saveSettings, type LocalNight } from '../lib/db.ts'
import { fmtDay, fmtDur } from '../lib/format.ts'
import { session, startNight } from '../session.ts'
import { severity } from '../sonar/night.ts'
import { go, Notice, Toggle } from '../components/ui.tsx'

function greeting() {
  const h = new Date().getHours()
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

function useCharging() {
  const [charging, setCharging] = useState<boolean | null>(null)
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<{ charging: boolean; addEventListener: (e: string, f: () => void) => void }> }
    nav.getBattery?.().then((b) => {
      setCharging(b.charging)
      b.addEventListener('chargingchange', () => setCharging(b.charging))
    }).catch(() => {})
  }, [])
  return charging
}

export function Tonight() {
  const [settings, setSettings] = useState(loadSettings)
  const [last, setLast] = useState<LocalNight | null>(null)
  const { user } = account.use()
  const { status, error } = session.use()
  const version = nightsChanged.use()
  const charging = useCharging()
  useEffect(() => void allNights().then((n) => setLast(n.find((x) => !x.partial) ?? null)), [version])
  const update = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveSettings(next)
  }
  const begin = async () => {
    await startNight()
    if (session.get().status === 'running') go('#/live')
  }
  const sev = last ? severity(last.summary.eventsPerHour) : null
  return (
    <main className="screen tonight">
      <p className="eyebrow">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <h1 className="display">
        {greeting()}
        {user ? `, ${user.name}` : ''}.
      </h1>

      <div className="hero">
        <button className="sonar-btn" onClick={begin} disabled={status === 'starting'} aria-describedby="hero-sub">
          <span className="ring r1" />
          <span className="ring r2" />
          <span className="ring r3" />
          <span className="sonar-core">
            <strong>{status === 'starting' ? 'Starting…' : status === 'running' ? 'Listening' : 'Begin night'}</strong>
            <small id="hero-sub">{settings.alarm ? `Wake ${settings.wake}` : 'No alarm'}</small>
          </span>
        </button>
        {status === 'running' && <a className="btn ghost" href="#/night">Return to night mode</a>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}

      <section className="card">
        <div className="row">
          <label className="field">
            <span>Wake alarm</span>
            <input type="time" value={settings.wake} onChange={(e) => update({ wake: e.target.value })} />
          </label>
          <Toggle label="Gentle alarm" checked={settings.alarm} onChange={(alarm) => update({ alarm })} />
        </div>
      </section>

      <section className="card checklist" aria-label="Before you sleep">
        <h2>Before you sleep</h2>
        <ul>
          <li className={charging ? 'ok' : charging === false ? 'warn' : ''}>
            <b>{charging ? 'Charging' : 'Plug in your phone'}</b>
            <span>Sonar runs all night with the screen dimmed.</span>
          </li>
          <li>
            <b>Volume up, silent mode off</b>
            <span>The chirps are above human hearing. Pets may notice them.</span>
          </li>
          <li>
            <b>Phone 0.5–1 m away, facing your chest</b>
            <span>On the nightstand at mattress height works best. Nothing in between.</span>
          </li>
          <li>
            <b>Do Not Disturb on</b>
            <span>Calls and sounds interrupt the microphone.</span>
          </li>
        </ul>
      </section>

      {last && (
        <a className="card last-night" href={`#/report/${last.id}`}>
          <div>
            <p className="eyebrow">Last night · {fmtDay(last.startedAt)}</p>
            <p className="big">{fmtDur(last.summary.tracked)}</p>
            <p className="muted">{last.summary.rate ? `${last.summary.rate.avg} breaths/min` : 'Breathing not measured'}</p>
          </div>
          {sev && <span className={`chip ${sev.tone}`}>{last.summary.eventsPerHour ?? '–'}/h · {sev.label}</span>}
        </a>
      )}
    </main>
  )
}
