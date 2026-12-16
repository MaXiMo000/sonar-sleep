import { Header } from '../components/ui.tsx'
import { account } from '../lib/api.ts'

/** What the app keeps, where, and for how long. */
export function Privacy() {
  const { accounts } = account.use()
  return (
    <main className="screen">
      <Header title="Privacy" back="#/settings" />
      <p className="muted">Sonar Sleep works without an account. This is everything it keeps, where it keeps it, and for how long.</p>

      <section className="card">
        <h2>On this device</h2>
        <ul className="facts">
          <li><b>No audio.</b> The microphone signal is turned into chest movement as it arrives, then thrown away. It is never recorded, stored or sent.</li>
          <li><b>Your nights:</b> a breathing trace (chest movement four times a second, in hundredths of a millimetre), when you moved, and the night’s summary. They stay in this browser until you delete them.</li>
          <li><b>Settings:</b> alarm and reminder times, chirp volume and sonar band.</li>
        </ul>
      </section>

      {!accounts && (
        <section className="card">
          <h2>On the server</h2>
          <p className="muted">Nothing. This is a demo server with accounts and sync turned off. On a full server, accounts are optional and keep what is listed below.</p>
        </section>
      )}

      <section className="card">
        <h2>With an account</h2>
        <p className="muted">Accounts are optional. Signing in keeps these on the server:</p>
        <ul className="facts">
          <li><b>Every night you sync, with its full breathing trace.</b> Nights are stored as the app sends them, not end-to-end encrypted, so whoever runs the server can read them.</li>
          <li>Your first name, and your email address and Google account id if you sign in with Google.</li>
          <li>Passkey public keys (there are no passwords), and sign-in sessions, kept only as hashes.</li>
          <li>The ids of nights you deleted, so your other devices delete them too.</li>
          <li>For bedtime reminders: this browser’s push address and keys, the reminder time and your time zone.</li>
        </ul>
        <p className="muted">Deleting a night removes it from the server. Deleting your account in Settings removes everything above. Nights on this device stay until you delete them here.</p>
      </section>

      <section className="card">
        <h2>Who else sees it</h2>
        <ul className="facts">
          <li>No ads, analytics or third-party scripts. Nothing is sold or shared.</li>
          <li>Signing in with Google tells Google you use Sonar Sleep.</li>
          <li>Reminders travel through your browser’s push service (Google, Apple or Mozilla), encrypted so it can’t read them.</li>
          <li>The server holds IP addresses in memory to limit request rates and never stores them. Its hosting provider may keep standard request logs.</li>
        </ul>
      </section>

      <p className="muted">Sonar Sleep is not a medical device. It can’t detect, diagnose or rule out any condition.</p>
    </main>
  )
}
