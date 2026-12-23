import '@fontsource-variable/fraunces'
import '@fontsource-variable/inter'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { refreshAccount } from './lib/api.ts'
import { allNights, putNight } from './lib/db.ts'
import { restoreSamples } from './lib/samples.ts'
import { installPrompt, type InstallEvent } from './lib/notify.ts'
import { withSummary } from './sonar/night.ts'

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt.set(e as InstallEvent)
})

if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ hash?: unknown }>) => {
    if (typeof e.data?.hash === 'string' && e.data.hash.startsWith('#/')) location.hash = e.data.hash
  })
}

// A night cut short by a crash or closed tab still has its last checkpoint; analyse and keep it.
void allNights().then((nights) => Promise.all(nights.filter((n) => n.partial).map((n) => putNight({ ...withSummary(n), partial: false }))))
void refreshAccount()
restoreSamples()
addEventListener('online', () => void refreshAccount())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
