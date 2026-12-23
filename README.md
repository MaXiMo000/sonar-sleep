# Sonar Sleep

Turn a phone into a contact-free breathing monitor. Sonar Sleep plays inaudible chirps (18–22 kHz) from the phone's speaker and listens to their echoes. From the echo's phase it measures your chest moving by a few millimetres from about a metre away. In the morning you get a report: breathing rate, dips in breathing depth, restlessness, and the whole night drawn as a ridgeline.

No wearable, no camera, no app store. It's an installable web app.

**Try it:** [sonar-sleep.onrender.com](https://sonar-sleep.onrender.com). The first screen shows the app's own tracker following a simulated sleeper, before anything asks for a microphone, and one tap opens [a sample night](https://sonar-sleep.onrender.com/#/report/sample-1) with three weeks of history.

| First screen (phone) | Sample report (desktop) |
| --- | --- |
| <img src="docs/screenshots/first-screen.jpg" alt="The first screen: the headline, a sonar view locked onto a simulated chest 0.77 m away, its breathing trace and 15 breaths per minute" width="260"> | <img src="docs/screenshots/report.jpg" alt="A sample night's report on desktop: dips per hour, breathing stats, the rate through the night and the dips" width="540"> |

> **Not a medical device.** Sonar Sleep is a general-wellness and research project. It measures chest movement, not airflow, and it does not detect, diagnose, screen for or rule out any condition, including sleep apnea. Its measures have not been clinically validated. Talk to a doctor about any health concern.

## Features

- **See it before you try it:** the first screen runs the app's tracker on a simulated bedroom, in the same sonar view and millimetre trace the live screen uses, labelled as a simulation.
- **Sample nights:** one tap makes a full sample report and three weeks of history. They are made up, marked on every view, kept apart from real nights (never stored or synced) and removed in one tap; a link to a sample night works on its own.
- **Device check:** before asking for the microphone, the app checks whether this device can run the sonar (secure page, microphone, audio rate, screen lock, phone or computer) and says what to change.
- **Ultrasonic FMCW sonar in the browser:** an AudioWorklet chirp generator, dechirp + FFT range profiles, automatic chest-bin selection, and phase tracking with circle-fit centring.
- **Live calibration:** a sonar scope showing where movement is, a live breathing waveform in millimetres, distance, rate and signal quality.
- **Night mode:** a near-black screen with a dim clock and an orb that breathes with you, a wake lock, hold-to-end, and a gentle wake alarm. A watchdog restarts the sonar if the phone stops it (suspended audio, a call taking the microphone) and shows "Sonar stopped", with a notification, when it can't. Night mode also warns when the browser won't keep the screen on.
- **Morning report:** breathing rate, dips in breathing depth per hour, a rate timeline, a breathing-depth ridgeline, and expandable snippets around each dip. You can print it or export the data.
- **Breathe:** guided wind-down breathing (Calm, Box, 4-7-8). With sonar on, a second ring shows your real breathing, and you get a score for how closely you followed the guide.
- **Share your night:** a poster of the night's breathing ridgeline and headline numbers, shared through the phone's share sheet.
- **Streaks and insights:** nights in a row, your best night, and this week compared with last week.
- **Local-first:** nights are stored in IndexedDB and checkpointed every minute, and a night cut short by a crash is recovered.
- **Optional account:** sign in with Google or a passkey (no passwords) to sync nights across devices. Accounts can hold several passkeys. Sync deletes a night only when it was deleted on purpose: deletions travel as tombstones, a night the server is missing is uploaded again, and each night stays with the account it was recorded under.
- **Notifications:** bedtime reminders via Web Push, a "good morning" alert, and a warning if tracking is interrupted.
- **Installable PWA:** works fully offline after the first visit, opens from its cache within 2 s even while a free server wakes, cleans up old builds automatically, has home-screen shortcuts (Tonight, Breathe, History), and supports light and dark themes. On desktop the screens use the width.

## How it works

1. A 1024-sample linear chirp (18–22 kHz) plays on repeat. Each microphone frame is aligned to the chirp period.
2. Each frame is mixed with the chirp and Fourier-transformed. Every FFT bin is a range of ~4.3 cm.
3. Frames are cut where the direct speaker-to-mic sound arrives, not where the speaker started, and every echo's phase is measured relative to it. Phones often drop audio blocks and run the speaker and mic on slightly different clocks; cut this way, every echo keeps a fixed delay from the frame start, so neither problem reaches the tracker. After a lost block the direct sound arrives early, so the tracker looks for it on both sides of the cut, steps back, and counts the skipped frame as elapsed time, which keeps the breathing rate exact. The tracker picks the range bin with the strongest periodic motion in the breathing band (6–40 breaths/min). It fits a circle to that bin's I/Q trajectory and converts phase to displacement: `mm = Δφ · λ / 4π`.
4. Overnight, breathing depth is compared with a 2-minute baseline, which starts again after every movement (a new sleeping position changes how much breathing the sonar sees). A drop of at least 30% lasting 10–120 s is a dip, and a drop of 70% or more is a deep dip. These are the app's own measures of chest movement. They are not clinical scoring rules, which use airflow and oxygen sensors (an apnea, for example, is a drop in airflow of at least 90%).

Steady tracking allocates no memory per frame: the audio thread and the page pass the same few frame buffers back and forth, and the tracker reuses its working arrays.

Raw audio never leaves the device. The in-app **Privacy** page (Settings → Your data) lists everything that is stored: nights stay on the device, and with an account every synced night, including its breathing trace, is also stored on the server, not end-to-end encrypted.

## Prior work

Tracking breathing with a phone's own speaker and microphone was shown by [ApneaApp](https://homes.cs.washington.edu/~gshyam/Papers/apneaapp.pdf): R. Nandakumar, S. Gollakota and N. F. Watson, "Contactless Sleep Apnea Detection on Smartphones", MobiSys 2015 ([doi:10.1145/2742647.2742674](https://doi.org/10.1145/2742647.2742674)). It used FMCW sonar on Android phones and was evaluated against sleep studies in a clinic. Sonar Sleep is an independent web implementation of the same idea (FMCW chirps, range bins, chest phase tracking) and is not affiliated with that work.

## Project layout

```
src/
  main.tsx        startup: service worker, crash recovery, account check, sample nights
  App.tsx         hash routes and the tab bar
  sonar/          signal processing, no UI (runs in the browser and in tests)
    dsp.ts        chirp, dechirp + FFT range profiles, breathing tracker
    night.ts      overnight recorder and analysis (dips, rates, depth)
    bedroom.ts    simulated bedroom: what the microphone hears from a breathing chest
    sampleNight.ts  synthetic nights for the tests and the sample nights
    breath.ts     guided breathing patterns and the follow score
    engine.ts     Web Audio plumbing: speaker, microphone, worklet
  session.ts      the night in progress: engine, watchdog, wake lock, checkpoints, alarm
  demo.ts         the first screen's tracker running on the simulated bedroom
  lib/            app services: API and sync rules, IndexedDB, settings, notifications,
                  wake lock, sonar watchdog, device check, sample nights (and their
                  worker), insights, share poster
  components/     reusable UI and canvas charts
  screens/        one file per screen (Tonight, Live, Night, Breathe, Report, History, Settings, Account, Privacy)
public/
  sonar-worklet.js  audio thread: plays the chirp, returns aligned mic frames
  sw.js             offline cache, push and notification clicks
server/
  main.ts         configuration (including demo mode) and startup
  app.ts          wires middleware and routes together
  security.ts     headers, rate limits, client address, CSRF checks
  http.ts         shared request types and helpers
  auth.ts         passkeys and sessions
  google.ts       Google sign-in (OpenID Connect with PKCE)
  nights.ts       night sync routes and deletion tombstones
  push.ts         push subscriptions and bedtime reminders
  db.ts           SQLite schema
  schemas.ts      request validation
scripts/
  bland-altman.ts agreement with a reference recording (see docs/validation.md)
  dev.ts          API and Vite dev servers together
  icons.ts        app icons
docs/
  validation.md   protocol for checking the app against a reference
  phone-test.md   five-minute test on a real phone
test/             simulated bedroom and nights, API security, Google sign-in, sync, watchdog,
                  device check, sample nights, first screen, breathing, insight and
                  agreement-script tests
```

Data flows one way: microphone frames → `RangeProfiler` → `Tracker` samples → `Recorder` (4 Hz trace) → `analyze` → a `Night`, stored in IndexedDB and optionally synced.

## Setup

Requires Node.js 24 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173. Microphone access needs a secure context, so to test on a phone you have to serve over HTTPS (see Deploy).

## Configuration

Copy `.env.example` to `.env` and fill it in. The server reads `.env` on start. In production, set the same variables in your host's environment.

| Variable | Required | Purpose |
| --- | --- | --- |
| `ORIGIN` | Yes in production (not on Render) | Public address of the app, e.g. `https://sleep.example.com`. Passkeys and Google sign-in are bound to it. Must be HTTPS outside localhost. For local development use `http://localhost:5173`. On Render it defaults to the service's onrender.com address. |
| `PORT` | No | Server port (default `8787`). |
| `DATA_DIR` | No | Folder for the SQLite database (default `./data`). |
| `DEMO_MODE` | No | `1` turns accounts, sync and reminders off, so the server stores nothing. For hosts whose disk is wiped on restart, such as Render's Free plan. Nights stay on each device. |
| `TRUST_PROXY` | No | How many reverse proxies in front of the app append to `X-Forwarded-For` (`1` on Render). Rate limits use the address the outermost of them saw; anything further left in the header comes from the client and is ignored. Default `0`: the connection's own address. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | Turn on "Continue with Google". Set both or neither. See below. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | No | Turn on bedtime reminders. Generate them once with `npm run vapid`. |
| `VAPID_SUBJECT` | With VAPID keys | A contact for push services: `mailto:you@example.com` or your site URL. |

Without the optional variables the app still works: passkey accounts, sync and every on-device feature. With `DEMO_MODE=1` only the on-device features run.

### Sign-in options

- **Passkeys** are always on. A passkey is created by the phone or computer (Face ID, fingerprint or screen lock) and synced by iCloud Keychain or Google Password Manager. There is no password to leak.
- **Google** is on when the two Google variables are set. The first Google sign-in creates an account. A Google user can add a passkey later from Settings for faster sign-in.

### Google sign-in setup

You need a Google account and about ten minutes. Google's console names change from time to time; the steps below use the current **Google Auth Platform** names.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (top bar → project picker → **New project**), for example "Sonar Sleep".
2. Go to **APIs & Services → OAuth consent screen**. This opens the **Google Auth Platform**. Click **Get started** and fill in:
   - **App name**: Sonar Sleep
   - **User support email**: your email
   - **Audience**: **External**
   - **Contact information**: your email
3. Under **Branding**, add your domain (for example `example.com`) to **Authorized domains**. Optionally add your logo and links to your privacy policy (the app's own page is `https://<your-domain>/#/privacy`) and terms.
4. Under **Data access**, click **Add or remove scopes** and select `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. These are basic scopes, so Google does not need to review the app.
5. Under **Audience**:
   - While testing, the app is in **Testing** mode and only the people you add under **Test users** can sign in (up to 100).
   - When ready, click **Publish app** so anyone with a Google account can sign in.
6. Under **Clients**, click **Create client**:
   - **Application type**: **Web application**
   - **Name**: Sonar Sleep web
   - **Authorized JavaScript origins**: `https://sleep.example.com`, plus `http://localhost:5173` for local development
   - **Authorized redirect URIs**: `https://sleep.example.com/api/auth/google/callback`, plus `http://localhost:5173/api/auth/google/callback` for local development

   The redirect URI must be exactly `ORIGIN` + `/api/auth/google/callback`.
7. Click **Create**. Copy the **Client ID** and **Client secret** into `.env`:

   ```bash
   GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-...
   ```

   Keep the secret out of git (`.env` is already ignored). Google shows the secret only once, so store it in your password manager or host's secret settings.
8. Restart the server. "Continue with Google" now appears on the sign-in screen.

**If sign-in fails:**
- `redirect_uri_mismatch`: the redirect URI in Google doesn't exactly match `ORIGIN/api/auth/google/callback`. Check the scheme, port and that there's no trailing slash.
- `access blocked` or "app not verified": you're signing in with an account that isn't listed under **Test users** while the app is in Testing mode.
- The app says "took too long or was opened in another browser": sign-in has to finish in the same browser within 10 minutes.

### Bedtime reminders setup

1. Run `npm run vapid` and copy the two keys into `.env` as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
2. Set `VAPID_SUBJECT=mailto:you@example.com`.
3. Restart the server. Keep these keys stable: changing them cancels every device's reminders.

## Deploy

### On Render (recommended)

The repo includes a [Render Blueprint](https://render.com/docs/infrastructure-as-code) (`render.yaml`) for a public demo: one Docker web service on the Free plan in Singapore, with HTTPS, health checks and automatic deploys from `main`. The Free plan has no persistent disk and sleeps after 15 idle minutes, so the database would start empty after every deploy, restart or sleep, and reminders couldn't fire while it sleeps. The blueprint therefore sets `DEMO_MODE=1`: accounts, sync and reminders are off, the server stores nothing, and nights stay on each device.

1. Sign in to [Render](https://dashboard.render.com/) with GitHub.
2. Click **New → Blueprint** and pick this repository. Render reads `render.yaml` and shows the `sonar-sleep` service.
3. Leave **`ORIGIN`** empty: the app uses its `https://<name>.onrender.com` address automatically. Click **Apply**.
4. The first build takes a few minutes. Your address appears at the top of the service page, normally `https://sonar-sleep.onrender.com`. Render adds a short suffix if that name is taken.

To run it elsewhere, change `region` in `render.yaml` (`oregon`, `ohio`, `virginia` or `frankfurt`) before the first deploy. Render can't move an existing service, and a blueprint sync that changes its region fails: to move one, delete it, then create a new one from the blueprint.

**A demo that never sleeps: static hosting.** In demo mode the server only serves files, but on the Free plan the first visit after 15 idle minutes waits about 15 s while it wakes. The app also runs as plain static files: with no `/api` it simply has no accounts. A static site has no server to wake and costs nothing. Nights are stored per web address, so keep the same address: delete the web service first, then create a static site with the same name from a blueprint like this one.

```yaml
services:
  - type: web
    runtime: static
    name: sonar-sleep
    buildCommand: npm ci && npm run build
    staticPublishPath: dist
    headers:
      - path: /*
        name: Content-Security-Policy
        value: "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
      - path: /*
        name: Permissions-Policy
        value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=()"
      - path: /*
        name: Referrer-Policy
        value: no-referrer
      - path: /*
        name: X-Content-Type-Options
        value: nosniff
      - path: /assets/*
        name: Cache-Control
        value: public, max-age=31536000, immutable
      - path: /sw.js
        name: Cache-Control
        value: no-cache
```

Returning visitors don't wait either way: the app's offline cache opens the page after 2 s if the server hasn't answered.

**Full deployment, with accounts, sync and reminders:**

1. In the service's settings, switch to a paid instance (Starter is the smallest; it doesn't sleep) and add a 1 GB disk mounted at `/data`. See [Render pricing](https://render.com/pricing).
2. Under **Environment**, delete `DEMO_MODE`. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Google sign-in, and `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (from `npm run vapid`) and `VAPID_SUBJECT` for reminders. Each pair is optional.
3. If you use Google sign-in, add the address in Google Cloud under **Clients → your client**:
   - **Authorized JavaScript origins:** `https://sonar-sleep.onrender.com`
   - **Authorized redirect URIs:** `https://sonar-sleep.onrender.com/api/auth/google/callback`

Things to know:

- **One instance:** the database is SQLite in `/data`, so run one instance. That's plenty for thousands of users, because all the audio work happens on phones.
- **Custom domain:** add it under the service's **Settings → Custom Domains**. Then set `ORIGIN` to `https://your-domain` and update the two Google URLs. Choose the final domain early: passkeys belong to a domain, so a passkey made on the onrender.com address won't work on a new domain. Google sign-in keeps working.
- **Backups:** with a disk, Render snapshots it daily. Either way, you can download your nights at any time from Settings → Export all nights.

### Anywhere else with Docker

```bash
docker build -t sonar-sleep .
docker run -p 8787:8787 -v sonar-data:/data --env-file .env sonar-sleep
```

Put it behind an HTTPS reverse proxy (Caddy, nginx, a platform load balancer) and set `ORIGIN` to the public URL. `GET /api/health` returns `{"ok":true}` for health checks. The container starts as root only to hand the data folder to an unprivileged user, then runs the app as that user. Without Docker, `npm run build && npm start` serves the app and API from one process.

## Using it

- Put the phone on the nightstand at mattress height, 0.5–1 m away, facing your chest, and plug it in.
- Turn the volume up and switch silent mode off. Start the night, check the Live screen shows "Locked on", then tap **Sleep now**.
- If it struggles to lock on, switch the **Sonar band** to **Strong (16–20 kHz)**. Many phone speakers and microphones are much weaker above 20 kHz. Some people under 25 can faintly hear the Strong band.
- **Signal details** on the Live screen shows what the phone hears: echo level, background, audio glitches, whether the browser left mic processing on, and loudness per kHz. **Save diagnostic report** saves the last minute of these numbers (no audio) to a file you can share when reporting a problem.
- Web apps can't record with the screen off, so night mode keeps the screen on but almost black.
- On iPhone, add the app to the Home Screen to get notifications.

## Tests

```bash
npm test          # sonar simulation, night analysis, API, sync, watchdog, device check, sample nights and analysis-script tests
npm run typecheck
```

The sonar tests run the whole pipeline on a simulated bedroom (`test/sim.ts`): the phone's direct speaker-to-mic path, a wall, and a breathing chest 0.8 m away. Every run must keep a breathing trace with a rate within 1 breath/min for at least 90% of the samples after the first 40 s, and the sweep runs must also have a median rate within 0.25 breaths/min. Tested:

| Condition | Values |
| --- | --- |
| Breathing rate | 7, 10, 15, 20, 30 and 40 breaths/min |
| Chest movement | ±0.5, ±1, ±4 and ±8 mm |
| Echo against microphone noise, per audio sample | +16, 0 and −20 dB; ±0.5 mm at −10 dB |
| Speaker/mic clock drift | −100, +10, +100 and +500 ppm |
| Dropped audio | one 128-sample block every 0.5, 2 or 3 s |
| Band | Silent (18–22 kHz) and Strong (16–20 kHz) |

Also tested: a 25 s stop in breathing reads as one deep dip, distance and millimetre amplitude are right, a crash checkpoint recovers to the same report, a roll-over is flagged as movement (an audio glitch is not), after which tracking resumes 6 cm further away, and once the speaker goes quiet, noise alone produces no samples, so the watchdog reports the sonar stopped. The first screen's head start is long enough to show a distance, a rate and a full 30 s trace; sample nights come out the same every time with exactly the dips planted in them; and the first paint in `index.html` says the same as the screen that replaces it.

The night analysis runs on synthetic 8-hour nights: breathing that wanders in rate and depth, varies breath to breath, sensor noise, and a movement every 25–55 minutes into a position where the sonar sees 0.55–1.8 times as much breathing. Calm nights report no dips. Planted dips of 15–60 s removing 55–100% of the breathing are all found, in the right depth class, within 3 s of their start and 6 s of their length. Dips longer than about a minute read shorter, because the 2-minute baseline starts to include them.

All of this is simulated. It shows the signal processing does what it should, not how accurate the app is on real people, and the app has not yet run on a real phone. [docs/phone-test.md](docs/phone-test.md) is a five-minute check on your own phone; the diagnostic report it saves holds what's needed to tune the sonar. [docs/validation.md](docs/validation.md) is a five-night protocol against a chest belt or counted video, and `scripts/bland-altman.ts` analyses it.

## License

MIT
