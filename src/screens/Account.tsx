import { useState } from 'react'
import { GoogleButton } from '../components/GoogleButton.tsx'
import { Header, Notice } from '../components/ui.tsx'
import { useAction, type Message } from '../components/useAction.ts'
import { account, registerPasskey, signInWithGoogle, signInWithPasskey } from '../lib/api.ts'

/** Outcomes the Google redirect reports back as #/account/<status>. */
const RETURNS: Record<string, Message> = {
  cancelled: { tone: 'info', text: 'Google sign-in was cancelled.' },
  expired: { tone: 'error', text: 'That sign-in took too long or was opened in another browser. Please try again.' },
  failed: { tone: 'error', text: 'Google sign-in didn’t complete. Please try again.' },
}

/** Sign in and create an account, with Google or a passkey. */
export function Account({ status }: { status?: string }) {
  const { user, googleSignIn, online, loaded, accounts } = account.use()
  const [mode, setMode] = useState<'signin' | 'create'>('signin')
  const [name, setName] = useState('')
  const { busy, msg, run } = useAction()
  const shown = msg ?? (status ? RETURNS[status] : undefined)

  if (!loaded) return <main className="screen" aria-busy="true" />

  if (!accounts)
    return (
      <main className="screen account">
        <Header title="Account" back="#/settings" />
        <section className="empty">
          <p className="display">Accounts are off here.</p>
          <p className="muted">This is a demo server, so it doesn’t keep accounts or sync nights. Everything else works, and your nights stay on this device.</p>
          <a className="btn primary" href="#/tonight">Continue</a>
        </section>
      </main>
    )

  if (user)
    return (
      <main className="screen account">
        <Header title="Account" back="#/settings" />
        <section className="empty">
          <p className="display">{status === 'welcome' ? `Welcome, ${user.name}.` : `You’re signed in, ${user.name}.`}</p>
          <p className="muted">Your nights now sync to every device you sign in on.</p>
          <a className="btn primary" href="#/tonight">Continue</a>
          <a className="btn ghost" href="#/settings">Account settings</a>
        </section>
      </main>
    )

  return (
    <main className="screen account">
      <Header title="Account" back="#/settings" />
      <div className="segmented" role="tablist" aria-label="Sign in or create an account">
        <button role="tab" aria-selected={mode === 'signin'} onClick={() => setMode('signin')}>Sign in</button>
        <button role="tab" aria-selected={mode === 'create'} onClick={() => setMode('create')}>Create account</button>
      </div>
      {shown && <Notice tone={shown.tone}>{shown.text}</Notice>}
      {!online && <Notice tone="warn">You’re offline. Connect to sign in.</Notice>}

      <section className="card">
        {googleSignIn && (
          <>
            <GoogleButton onClick={signInWithGoogle} disabled={busy || !online} />
            <p className="divider"><span>or</span></p>
          </>
        )}
        {mode === 'signin' ? (
          <>
            <button className="btn primary wide" disabled={busy || !online} onClick={() => void run(signInWithPasskey)}>
              {busy ? 'Waiting for your passkey…' : 'Sign in with a passkey'}
            </button>
            <p className="muted">Uses Face ID, your fingerprint or screen lock. No password.</p>
          </>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => registerPasskey(name.trim()))
            }}
          >
            <label className="field">
              <span>Your first name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" required />
            </label>
            <button className="btn primary wide" disabled={busy || !online || !name.trim()}>
              {busy ? 'Waiting for your passkey…' : 'Create account with a passkey'}
            </button>
            <p className="muted">Your device saves a passkey for Sonar Sleep. No password, no email.</p>
          </form>
        )}
      </section>
      <p className="muted center-block">
        An account is optional. Without one, your nights stay on this device. <a className="link" href="#/privacy">What an account stores</a>
      </p>
    </main>
  )
}
