// Notices when the sonar stops producing samples overnight (the browser
// suspended audio, the microphone track ended, a call took the microphone)
// and decides when to restart it and when to tell the sleeper.

export type SonarHealth = 'ok' | 'recovering' | 'stopped'

/** No samples for this long means the sonar has stopped. */
const STALL_MS = 10_000
/** Restarts that fail before the sonar counts as stopped. */
const QUICK_TRIES = 2

export class Watchdog {
  private lastSample: number
  private lastTry = 0
  private tries = 0

  constructor(now: number) {
    this.lastSample = now
  }

  sample(now: number) {
    this.lastSample = now
    this.tries = 0
  }

  /**
   * Called every few seconds. Restarts at once when samples stop, again 15 s
   * later, then reports the sonar as stopped and keeps trying every 2 minutes
   * (a phone call, for example, can hold the microphone for a while).
   */
  check(now: number): { health: SonarHealth; restart: boolean } {
    if (now - this.lastSample < STALL_MS) return { health: 'ok', restart: false }
    const wait = this.tries === 0 ? 0 : this.tries <= QUICK_TRIES ? 15_000 : 120_000
    const restart = now - this.lastTry >= wait
    if (restart) {
      this.tries++
      this.lastTry = now
    }
    return { health: this.tries > QUICK_TRIES ? 'stopped' : 'recovering', restart }
  }
}
