// Can this device run the sonar? Checked before asking for the microphone,
// with what to change when the answer is no.

export type DeviceFacts = {
  secure: boolean
  microphone: boolean
  worklet: boolean
  /** The audio hardware's rate, or null when it couldn't be read. */
  sampleRate: number | null
  permission: PermissionState | null
  wakeLock: boolean
  touch: boolean
}

export type Check = { level: 'ok' | 'warn' | 'bad'; text: string; fix?: string }

/** One line per requirement; any 'bad' means the sonar can't start. */
export function assessDevice(f: DeviceFacts): Check[] {
  const checks: Check[] = []
  if (!f.secure) checks.push({ level: 'bad', text: 'The page isn’t secure', fix: 'Browsers allow the microphone only on https pages. Open the https address.' })
  if (!f.microphone || !f.worklet) checks.push({ level: 'bad', text: 'This browser can’t run the sonar', fix: 'Try Chrome or Safari.' })
  else if (f.permission === 'denied') checks.push({ level: 'bad', text: 'The microphone is blocked for this site', fix: 'Allow it in the browser’s site settings, then reload.' })
  else checks.push({ level: 'ok', text: f.permission === 'granted' ? 'Microphone allowed' : 'You’ll be asked for the microphone', fix: 'It’s used live and never recorded.' })
  if (f.sampleRate !== null)
    checks.push(
      f.sampleRate < 44100
        ? { level: 'bad', text: `Audio runs at ${f.sampleRate / 1000} kHz`, fix: 'The sonar needs 44.1 kHz or more to play its 18–22 kHz chirps.' }
        : { level: 'ok', text: `Audio at ${f.sampleRate / 1000} kHz`, fix: f.sampleRate < 48000 ? 'Chirps from 18 to 21 kHz.' : 'Chirps from 18 to 22 kHz.' },
    )
  checks.push(
    f.wakeLock
      ? { level: 'ok', text: 'Can keep the screen on' }
      : { level: 'warn', text: 'Can’t keep the screen on', fix: 'Turn off auto-lock for the night, or the sonar pauses when the screen does.' },
  )
  if (!f.touch) checks.push({ level: 'warn', text: 'This looks like a computer', fix: 'It runs, but laptop speakers and microphones rarely work above 18 kHz. A phone on the nightstand works best.' })
  return checks
}

/** Reads the facts from this browser without asking for anything. */
export async function deviceFacts(): Promise<DeviceFacts> {
  let sampleRate: number | null = null
  try {
    const ctx = new AudioContext()
    sampleRate = ctx.sampleRate
    void ctx.close()
  } catch {
    // no Web Audio: covered by the worklet check
  }
  const permission = await navigator.permissions
    ?.query({ name: 'microphone' as PermissionName })
    .then((p) => p.state, () => null)
  return {
    secure: isSecureContext,
    microphone: !!navigator.mediaDevices?.getUserMedia,
    worklet: 'AudioWorkletNode' in window,
    sampleRate,
    permission: permission ?? null,
    wakeLock: 'wakeLock' in navigator,
    touch: matchMedia('(pointer: coarse)').matches,
  }
}
