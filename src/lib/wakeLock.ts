/**
 * Keeps the screen on, re-acquiring the lock when the page becomes visible
 * again (browsers drop it when hidden). `onChange` hears whether the lock is
 * held, so night mode can warn that the screen may turn off and pause the
 * sonar. Returns a release function.
 */
export function keepAwake(onChange: (held: boolean) => void = () => {}): () => void {
  let lock: WakeLockSentinel | null = null
  let active = true
  const acquire = async () => {
    if (!active || document.visibilityState !== 'visible') return
    try {
      lock = await navigator.wakeLock.request('screen')
      // Also released when the page hides (and re-acquired when it shows) or by battery saver.
      lock.addEventListener('release', () => {
        if (active && document.visibilityState === 'visible') onChange(false)
      })
      onChange(true)
    } catch {
      lock = null // not supported or refused
      onChange(false)
    }
  }
  document.addEventListener('visibilitychange', acquire)
  void acquire()
  return () => {
    active = false
    document.removeEventListener('visibilitychange', acquire)
    void lock?.release().catch(() => {})
  }
}
