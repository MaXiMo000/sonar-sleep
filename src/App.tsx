import { useEffect, useSyncExternalStore } from 'react'
import { Account } from './screens/Account.tsx'
import { Breathe } from './screens/Breathe.tsx'
import { History } from './screens/History.tsx'
import { Live } from './screens/Live.tsx'
import { Night } from './screens/Night.tsx'
import { Privacy } from './screens/Privacy.tsx'
import { Report } from './screens/Report.tsx'
import { Settings } from './screens/Settings.tsx'
import { Tonight } from './screens/Tonight.tsx'
import { resetTheme } from './components/canvas.ts'
import { session } from './session.ts'

const subscribe = (fn: () => void) => {
  addEventListener('hashchange', fn)
  return () => removeEventListener('hashchange', fn)
}
const useHash = () => useSyncExternalStore(subscribe, () => location.hash || '#/tonight')

const TABS = [
  { href: '#/tonight', label: 'Tonight', icon: 'M12 3a7 7 0 1 0 9 9 9 9 0 1 1-9-9z' },
  { href: '#/breathe', label: 'Breathe', icon: 'M4 12c3-6 5-6 8 0s5 6 8 0' },
  { href: '#/history', label: 'History', icon: 'M4 19h16M7 15v-4M12 15V7M17 15v-6' },
  { href: '#/settings', label: 'Settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2M17 7l1.4-1.4M5.6 18.4 7 17M17 17l1.4 1.4M5.6 5.6 7 7' },
]

export function App() {
  const hash = useHash()
  const { status, health } = session.use()
  const [, route, arg] = hash.split('/')
  const immersive = route === 'night'
  useEffect(() => {
    document.documentElement.dataset.mode = immersive ? 'night' : ''
    resetTheme()
    scrollTo(0, 0)
  }, [hash, immersive])
  const screen =
    route === 'live' ? <Live /> :
    route === 'night' ? <Night /> :
    route === 'report' && arg ? <Report id={arg} /> :
    route === 'account' ? <Account status={arg} /> :
    route === 'privacy' ? <Privacy /> :
    route === 'breathe' ? <Breathe /> :
    route === 'history' ? <History /> :
    route === 'settings' ? <Settings /> :
    <Tonight />
  return (
    <>
      {screen}
      {!immersive && route !== 'live' && (
        <nav className="tabs" aria-label="Main">
          {status === 'running' && (
            <a className={`tab-live ${health === 'stopped' ? 'stopped' : ''}`} href="#/night">
              {health === 'stopped' ? '● Sonar stopped, tap to restart' : '● Listening, tap to return'}
            </a>
          )}
          {TABS.map((t) => (
            <a key={t.href} href={t.href} aria-current={hash.startsWith(t.href) || (t.href === '#/settings' && (route === 'account' || route === 'privacy')) ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} /></svg>
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
      )}
    </>
  )
}
