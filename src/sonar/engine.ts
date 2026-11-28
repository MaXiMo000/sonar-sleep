// Browser audio plumbing: plays the chirp, records the echo, runs the tracker.
import { makeBand, RangeProfiler, Tracker, txTable, type Sample } from './dsp.ts'

export type Engine = { stop(): Promise<void>; setGain(g: number): void; sampleRate: number }

/** Must be called from a user gesture (tap) so audio is allowed to start. */
export async function startEngine(onSample: (s: Sample) => void, gain: number): Promise<Engine> {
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
  const band = makeBand(ctx.sampleRate)
  const node = new AudioWorkletNode(ctx, 'sonar', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: { tx: txTable(band), gain },
  })
  ctx.createMediaStreamSource(stream).connect(node)
  node.connect(ctx.destination)
  const profiler = new RangeProfiler(band)
  const tracker = new Tracker(band)
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const { re, im } = profiler.process(e.data)
    const s = tracker.push(re, im)
    if (s) onSample(s)
  }
  await ctx.resume()
  return {
    sampleRate: ctx.sampleRate,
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
