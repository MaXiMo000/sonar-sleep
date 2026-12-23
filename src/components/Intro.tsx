import { useEffect } from 'react'
import { demo, DEMO_MPB, startDemo } from '../demo.ts'
import { showSamples } from '../lib/samples.ts'
import { LiveWave } from './LiveWave.tsx'
import { Scope } from './Scope.tsx'
import { go, Stat } from './ui.tsx'

/** What a new visitor sees first: what the app is, and its tracker following a simulated sleeper. */
export function Intro() {
  useEffect(() => startDemo(), [])
  const s = demo.use()
  return (
    <section className="intro" aria-labelledby="intro-title">
      <header className="intro-head">
        <p className="eyebrow brand">
          <img src="/favicon.svg" alt="" width="22" height="22" />
          Sonar Sleep
        </p>
        <h1 id="intro-title" className="display">Your phone can follow your breathing from a metre away.</h1>
      </header>
      <div className="intro-body">
        <p className="lede">
          Its speaker plays chirps above human hearing and its microphone listens to the echoes. As your chest rises and falls by a few
          millimetres, the echoes shift. No wearable, no camera, and the audio never leaves the phone.
        </p>
        <div className="actions">
          <button className="btn primary" onClick={() => { showSamples(); go('#/report/sample-1') }}>See a sample night</button>
          <a className="btn" href="#/live">Try it on this phone</a>
        </div>
      </div>
      <figure className="card intro-demo">
        <figcaption>
          <span className="chip">Simulation</span>
          <span className="muted">The app’s own tracker, following a sleeper 0.8 m away from simulated echoes.</span>
        </figcaption>
        <Scope metersPerBin={DEMO_MPB} source={demo} />
        <LiveWave source={demo} />
        <div className="stats">
          <Stat label="Distance" value={s?.distance != null ? s.distance.toFixed(2) : '–'} unit="m" />
          <Stat label="Breathing" value={s?.rate != null ? Math.round(s.rate) : '–'} unit="/min" />
          <Stat label="Signal" value={Math.round((s?.quality ?? 0) * 100)} unit="%" />
        </div>
      </figure>
    </section>
  )
}
