// Browser audio plumbing: plays the chirp, records the echo, runs the tracker.
import { bandLevels, makeBand, Tracker, txTable, type Band, type Sample } from './dsp.ts'

/** Chirp start frequency: 18 kHz is silent for most adults; 16 kHz is louder on many phones. */
export type SonarBand = 'silent' | 'strong'
export const BAND_START: Record<SonarBand, number> = { silent: 18000, strong: 16000 }

export type Engine = {
  stop(): Promise<void>
  setGain(g: number): void
  band: Band
  /** Mic processing the browser actually applied (it may ignore what we ask for). */
  mic: Pick<MediaTrackSettings, 'echoCancellation' | 'noiseSuppression' | 'autoGainControl'>
  /** Received loudness per 1 kHz band, refreshed about once a second. */
  levels(): { hz: number; db: number }[]
}

/** Must be called from a user gesture (tap) so audio is allowed to start. */
export async function startEngine(onSample: (s: Sample) => void, opts: { gain: number; band: SonarBand }): Promise<Engine> {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Error('This browser can’t run the sonar. Try Chrome or Safari.')
  const nav = navigator as Navigator & { audioSession?: { type: string } }
  // Safari: keep playing when the ringer switch is on silent, and allow recording.
  if (nav.audioSession) nav.audioSession.type = 'play-and-record'
  const ctx = new AudioContext({ latencyHint: 'playback' })
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    })
  } catch {
    await ctx.close()
    throw new Error('Microphone access is needed to hear the echoes. Allow it in your browser settings.')
  }
  const release = async () => {
    stream.getTracks().forEach((t) => t.stop())
    await ctx.close()
  }
  if (ctx.sampleRate < 44100) {
    await release()
    throw new Error('This device’s audio runs too slowly for ultrasonic sonar.')
  }
  try {
    await ctx.audioWorklet.addModule('/sonar-worklet.js')
  } catch {
    await release()
    throw new Error('Could not load the sonar. Check your connection and try again.')
  }
  const band = makeBand(ctx.sampleRate, 1024, BAND_START[opts.band])
  const node = new AudioWorkletNode(ctx, 'sonar', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: { tx: txTable(band), gain: opts.gain },
  })
  ctx.createMediaStreamSource(stream).connect(node)
  node.connect(ctx.destination)
  const tracker = new Tracker(band)
  let levels: { hz: number; db: number }[] = []
  let blocks = 0
  const perSecond = Math.round(ctx.sampleRate / band.n)
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (blocks++ % perSecond === 0) levels = bandLevels(e.data, ctx.sampleRate)
    const s = tracker.push(e.data)
    if (s) onSample(s)
    // The tracker has copied the frame: send the buffer back for the audio thread to refill.
    node.port.postMessage(e.data, [e.data.buffer])
  }
  // The browser can suspend audio (Safari also has "interrupted", for calls); resume at once
  // where it allows. Anything this can't fix stops the samples, and the session's watchdog restarts the sonar.
  ctx.onstatechange = () => {
    if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {})
  }
  await ctx.resume()
  const settings = stream.getAudioTracks()[0]?.getSettings() ?? {}
  return {
    band,
    mic: { echoCancellation: settings.echoCancellation, noiseSuppression: settings.noiseSuppression, autoGainControl: settings.autoGainControl },
    levels: () => levels,
    setGain: (g) => node.port.postMessage({ gain: g }),
    async stop() {
      node.port.onmessage = null
      await release()
    },
  }
}

/** Soft rising three-note chime for the wake alarm. */
export function playChime() {
  const ctx = new AudioContext()
  const notes = [523.25, 659.25, 783.99]
  for (let r = 0; r < 3; r++)
    notes.forEach((f, i) => {
      const t = ctx.currentTime + r * 2.2 + i * 0.35
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.25 * (r + 1) / 3, t + 0.05)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8)
      o.connect(g).connect(ctx.destination)
      o.start(t)
      o.stop(t + 1.9)
    })
  setTimeout(() => void ctx.close(), 8000)
}
