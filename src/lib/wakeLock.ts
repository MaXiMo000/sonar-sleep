/**
 * Keeps the screen on, re-acquiring the lock when the page becomes visible
 * again (browsers drop it when hidden). Returns a release function.
 */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null
  let active = true
  const acquire = async () => {
    try {
      if (active && document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen')
    } catch {
      lock = null // not supported or denied: the screen may dim, nothing else breaks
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
