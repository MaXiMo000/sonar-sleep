import { useEffect, useState } from 'react'
import { Header, Notice, Toggle } from '../components/ui.tsx'
import { account, deleteAccount, signIn, signOut, signUp, testPush } from '../lib/api.ts'
import { allNights, clearNights, loadSettings, saveSettings } from '../lib/db.ts'
import { disableReminders, enableReminders, installPrompt, isIos, isStandalone, remindersOn } from '../lib/notify.ts'

export function Settings() {
  const { user, pushKey, online } = account.use()
  const install = installPrompt.use()
  const [settings, setSettings] = useState(loadSettings)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)
  const [reminders, setReminders] = useState(false)
  useEffect(() => void remindersOn().then(setReminders).catch(() => {}), [user])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      if (ok) setMsg({ tone: 'info', text: ok })
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Something went wrong'
      // Cancelling the passkey sheet is not an error worth shouting about.
      if (!/NotAllowed|abort|cancel/i.test(text)) setMsg({ tone: 'error', text })
    } finally {
      setBusy(false)
    }
  }
  const update = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveSettings(next)
  }
  const exportAll = async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await allNights())], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'sonar-sleep-export.json'
    a.click()
    URL.revokeObjectURL(url)
  }
  const iosNeedsInstall = isIos() && !isStandalone()

  return (
    <main className="screen settings">
      <Header title="Settings" />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <section className="card">
        <h2>Account</h2>
        {user ? (
          <>
            <p>
              Signed in as <b>{user.name}</b> with a passkey. Your night summaries sync across your devices.
            </p>
            <div className="actions">
              <button className="btn ghost" disabled={busy} onClick={() => void run(signOut)}>Sign out</button>
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => confirm('Delete your account and every synced night? Nights stay on this device.') && void run(deleteAccount, 'Account deleted.')}
              >
                Delete account
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              Optional. Everything works on this device without an account. Sign in with a passkey (Face ID, fingerprint or screen lock) to sync nights and get bedtime reminders. No passwords, no email.
            </p>
            {!online && <Notice tone="warn">The server can’t be reached right now.</Notice>}
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                void run(() => signUp(name.trim()), 'Account created.')
              }}
            >
              <label className="field">
                <span>Your first name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" required />
              </label>
              <button className="btn primary wide" disabled={busy || !online}>Create passkey</button>
            </form>
            <button className="btn ghost wide" disabled={busy || !online} onClick={() => void run(signIn)}>I already have a passkey</button>
          </>
        )}
      </section>

      <section className="card">
        <h2>Bedtime reminder</h2>
        {iosNeedsInstall ? (
          <p className="muted">On iPhone, add Sonar Sleep to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on reminders.</p>
        ) : !user ? (
          <p className="muted">Sign in to get a nightly reminder on this device.</p>
        ) : !pushKey ? (
          <p className="muted">Reminders aren’t set up on this server.</p>
        ) : (
          <>
            <div className="row">
              <label className="field">
                <span>Remind me at</span>
                <input
                  type="time"
                  value={settings.reminder}
                  onChange={(e) => {
                    update({ reminder: e.target.value })
                    if (reminders) void run(() => enableReminders(e.target.value))
                  }}
                />
              </label>
              <Toggle
                label="Reminder"
                checked={reminders}
                onChange={(on) =>
                  void run(async () => {
                    if (on) await enableReminders(settings.reminder)
                    else await disableReminders()
                    setReminders(on)
                  })
                }
              />
            </div>
            {reminders && <button className="btn ghost" disabled={busy} onClick={() => void run(testPush, 'Test notification sent.')}>Send a test</button>}
          </>
        )}
      </section>

      {install && (
        <section className="card">
          <h2>Install</h2>
          <p className="muted">Install Sonar Sleep for a full-screen night mode and offline use.</p>
          <button className="btn primary" onClick={() => void install.prompt().then(() => installPrompt.set(null))}>Install app</button>
        </section>
      )}

      <section className="card">
        <h2>Your data</h2>
        <p className="muted">
          Raw audio never leaves this phone. It is processed on the device and thrown away. Only the breathing trace and the summary are saved{user ? ' and synced' : ''}.
        </p>
        <div className="actions">
          <button className="btn ghost" onClick={() => void exportAll()}>Export all nights</button>
          <button
            className="btn danger"
            onClick={() => confirm('Delete every night stored on this device?') && void run(clearNights, 'Local nights deleted.')}
          >
            Delete from this device
          </button>
        </div>
      </section>

      <section className="card about">
        <h2>How it works</h2>
        <p className="muted">
          Your phone’s speaker plays chirps from 18 to 22 kHz, above what most adults can hear. The microphone records their echoes, and the app measures your chest moving by a few millimetres from the echo’s phase. Breathing that drops by 30% or more for at least 10 seconds counts as an event.
        </p>
        <p className="muted">Not a medical device. It cannot diagnose sleep apnea. Talk to a doctor about any concerns.</p>
      </section>
    </main>
  )
}
