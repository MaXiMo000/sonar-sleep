import { useEffect, useState } from 'react'
import { Header, Notice, Toggle } from '../components/ui.tsx'
import { useAction } from '../components/useAction.ts'
import { account, deleteAccount, registerPasskey, signOut, testPush } from '../lib/api.ts'
import { allNights, clearNights } from '../lib/db.ts'
import { downloadJson } from '../lib/download.ts'
import { settings as settingsStore, updateSettings } from '../lib/settings.ts'
import { disableReminders, enableReminders, installPrompt, isIos, isStandalone, remindersOn } from '../lib/notify.ts'

export function Settings() {
  const { user, pushKey, online, accounts } = account.use()
  const install = installPrompt.use()
  const settings = settingsStore.use()
  const { busy, msg, run } = useAction()
  const [reminders, setReminders] = useState(false)
  useEffect(() => void remindersOn().then(setReminders).catch(() => {}), [user])
  const exportAll = async () => downloadJson('sonar-sleep-export.json', await allNights())
  const iosNeedsInstall = isIos() && !isStandalone()

  return (
    <main className="screen settings">
      <Header title="Settings" />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <section className="card">
        <h2>Account</h2>
        {!accounts ? (
          <p className="muted">This is a demo server, so accounts and sync are turned off. Your nights stay on this device, and everything else works.</p>
        ) : user ? (
          <>
            <div className="who">
              <b>{user.name}</b>
              {user.email && <span className="muted">{user.email}</span>}
              <span className="chips">
                {user.google && <span className="chip">Google</span>}
                {user.passkeys > 0 && <span className="chip">{user.passkeys === 1 ? 'Passkey' : `${user.passkeys} passkeys`}</span>}
              </span>
            </div>
            <p className="muted">Your nights sync to every device you sign in on.</p>
            <button className="btn ghost wide" disabled={busy || !online} onClick={() => void run(() => registerPasskey(), 'Passkey added. You can now sign in with it.')}>
              {user.passkeys ? 'Add a passkey on this device' : 'Add a passkey for quick sign-in'}
            </button>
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
            <p className="muted">Optional. Sign in to sync your nights across devices and get bedtime reminders. Everything else works without an account.</p>
            <a className="btn primary wide" href="#/account">Sign in or create account</a>
          </>
        )}
      </section>

      <section className="card">
        <h2>Bedtime reminder</h2>
        {!accounts ? (
          <p className="muted">Reminders come from the server, and this demo server has them turned off.</p>
        ) : iosNeedsInstall ? (
          <p className="muted">On iPhone, add Sonar Sleep to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on reminders.</p>
        ) : !user ? (
          <p className="muted">
            <a className="link" href="#/account">Sign in</a> to get a nightly reminder on this device.
          </p>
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
                    updateSettings({ reminder: e.target.value })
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
          Raw audio never leaves this phone. It is processed on the device and thrown away. Only the breathing trace and the summary are saved{user ? ' and synced' : ''}.{' '}
          <a className="link" href="#/privacy">Privacy details</a>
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
          Your phone’s speaker plays chirps from 18 to 22 kHz, above what most adults can hear. The microphone records their echoes, and the app measures your chest moving by a few millimetres from the echo’s phase. Breathing that is at least 30% shallower than in the minutes before, for 10 seconds or more, counts as a dip.
        </p>
        <p className="muted">Not a medical device: it can’t detect, diagnose or rule out any condition. Talk to a doctor about any concerns.</p>
      </section>
    </main>
  )
}
