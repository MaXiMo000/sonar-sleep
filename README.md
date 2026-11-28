# Sonar Sleep

Turn a phone into a contact-free breathing monitor. Sonar Sleep plays inaudible chirps (18–22 kHz) from the phone's speaker and listens to their echoes. From the echo's phase it measures your chest moving by a few millimetres from about a metre away. In the morning you get a report: breathing rate, breathing pauses and shallow-breathing events, restlessness, and the whole night drawn as a ridgeline.

No wearable, no camera, no app store. It's an installable web app.

> Sonar Sleep is a screening aid, not a medical device. It cannot diagnose sleep apnea.

## Features

- **Ultrasonic FMCW sonar in the browser:** an AudioWorklet chirp generator, dechirp + FFT range profiles, automatic chest-bin selection, and phase tracking with circle-fit centring.
- **Live calibration:** a sonar scope showing where movement is, a live breathing waveform in millimetres, distance, rate and signal quality.
- **Night mode:** a near-black screen with a dim clock and an orb that breathes with you, a wake lock, hold-to-end, and a gentle wake alarm.
- **Morning report:** events per hour with AHI-style bands, a rate timeline, a breathing-depth ridgeline, and expandable event snippets. You can print it for a doctor or export the data.
- **Breathe:** guided wind-down breathing (Calm, Box, 4-7-8). With sonar on, a second ring shows your real breathing, and you get a score for how closely you followed the guide.
- **Share your night:** a poster of the night's breathing ridgeline and headline numbers, shared through the phone's share sheet.
- **Streaks and insights:** nights in a row, your best night, and this week compared with last week.
- **Local-first:** nights are stored in IndexedDB and checkpointed every minute, and a night cut short by a crash is recovered.
- **Optional account:** passkey sign-in (no passwords) syncs nights across devices.
- **Notifications:** bedtime reminders via Web Push, a "good morning" alert, and a warning if tracking is interrupted.
- **Installable PWA:** works fully offline after the first visit, cleans up old builds automatically, has home-screen shortcuts (Tonight, Breathe, History), and supports light and dark themes.

## How it works

1. A 1024-sample linear chirp (18–22 kHz) plays on repeat. Each microphone frame is aligned to the chirp period.
2. Each frame is mixed with the chirp and Fourier-transformed. Every FFT bin is a range of ~4.3 cm.
3. Every echo's phase is measured relative to the direct speaker-to-mic path, which cancels timing jitter in the audio stack. The tracker picks the range bin with the strongest periodic motion in the breathing band (6–40 breaths/min). It fits a circle to that bin's I/Q trajectory and converts phase to displacement: `mm = Δφ · λ / 4π`.
4. Overnight, breathing depth is compared with a 2-minute baseline. A drop of at least 30% lasting 10–120 s is an event, and a drop of 70% or more is a pause.

Raw audio never leaves the device.

## Project layout

```
src/
  sonar/          signal processing, no UI (runs in the browser and in tests)
    dsp.ts        chirp, dechirp + FFT range profiles, breathing tracker
    night.ts      overnight recorder and analysis (events, rates, depth)
    breath.ts     guided breathing patterns and the follow score
    engine.ts     Web Audio plumbing: speaker, microphone, worklet
  session.ts      the night in progress: engine, wake lock, checkpoints, alarm
  lib/            app services: API and sync rules, IndexedDB, settings,
                  notifications, wake lock, insights, share poster
  components/     reusable UI and canvas charts
  screens/        one file per screen (Tonight, Live, Night, Breathe, Report, History, Settings)
public/
  sonar-worklet.js  audio thread: plays the chirp, returns aligned mic frames
  sw.js             offline cache, push and notification clicks
server/
  main.ts         configuration and startup
  app.ts          wires middleware and routes together
  security.ts     headers, rate limits, CSRF checks
  auth.ts         passkeys and sessions
  nights.ts       night sync routes
  push.ts         push subscriptions and bedtime reminders
  db.ts           SQLite schema
  schemas.ts      request validation
test/             pipeline simulation, API security, sync, breathing and insight tests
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

| Variable | Purpose |
| --- | --- |
| `PORT` | API/server port (default 8787) |
| `ORIGIN` | Public origin, e.g. `https://sleep.example.com`. Passkeys are bound to its host. Must be HTTPS outside localhost. |
| `DATA_DIR` | Folder for the SQLite database |
| `TRUST_PROXY` | `1` behind a reverse proxy that sets `X-Forwarded-For` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push keys for bedtime reminders. Generate them with `npm run vapid`. |

## Deploy

```bash
docker build -t sonar-sleep .
docker run -p 8787:8787 -v sonar-data:/data --env-file .env sonar-sleep
```

Put it behind an HTTPS reverse proxy (Caddy, nginx, a platform load balancer) and set `ORIGIN` to the public URL. `GET /api/health` returns `{"ok":true}` for load-balancer and container health checks. Without Docker, `npm run build && npm start` serves the app and API from one process.

## Using it

- Put the phone on the nightstand at mattress height, 0.5–1 m away, facing your chest, and plug it in.
- Turn the volume up and switch silent mode off. Start the night, check the Live screen shows "Locked on", then tap **Sleep now**.
- Web apps can't record with the screen off, so night mode keeps the screen on but almost black.
- On iPhone, add the app to the Home Screen to get notifications.

## Tests

```bash
npm test          # signal-processing simulation + API security tests
npm run typecheck
```

The sonar tests simulate a bedroom (a direct speaker-to-mic path, a wall, and a breathing chest that stops for 25 s) through the full pipeline. They check the breathing rate, distance, millimetre amplitude, the detected pause, crash recovery, and tracking under slight speaker/mic clock drift.

Tracking assumes the speaker and microphone share one audio clock, as built-in phone hardware does. External audio devices with independent clocks can drift too far for it.

## License

MIT
