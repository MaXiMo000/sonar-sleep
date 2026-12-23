import { removeSamples } from '../lib/samples.ts'
import { go, Notice } from './ui.tsx'

/** Marks every sample view, with the one-tap way out. */
export function SampleBanner() {
  return (
    <Notice>
      <b>Sample nights.</b> Made-up data that shows what reports look like, not anyone’s sleep.{' '}
      <button className="link" onClick={() => { removeSamples(); go('#/history') }}>Remove samples</button>
    </Notice>
  )
}
