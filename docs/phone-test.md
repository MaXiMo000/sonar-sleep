# Five-minute phone test

The sonar has been tested on simulated rooms only. This test shows whether it works on your phone, and saves the numbers needed to tune it. It takes five minutes and records no audio.

## You need

- Your phone, charged, and the address of the app (the live demo or your own deployment).
- A quiet room, a bed or a chair, and a way to time a minute.

## Steps

1. **Device check (30 s).** Open the app on the phone (Chrome on Android, Safari on iPhone). Tap **Try it on this phone**. Write down every line of the **This device** list, especially anything not ticked.
2. **Set up (30 s).** Turn the volume up and silent mode off. Put the phone 0.5–1 m from your chest at chest height, facing you, with nothing in between. Lie or sit still.
3. **Start (1 min).** Tap **Start sonar** and allow the microphone. Wait a minute without moving. Note the last message on the status line (for example "Locked on" or "Can't hear the chirp").
4. **Count (1 min).** Breathe normally and count your breaths for exactly one minute (inhalations), or have someone count for you. Note the app's **Breathing** number at the end of the minute.
5. **Hold (30 s).** Hold your breath for 15 seconds, then breathe again. Watch whether the trace goes flat and comes back.
6. **If it doesn't lock on**, switch the **Sonar band** to **Strong** and repeat steps 3–5.
7. **Save (30 s).** Open **Signal details** and tap **Save diagnostic report**. The file holds the last minute of numbers, the device check and the sonar settings. It contains no audio.
8. Tap **Cancel** to stop without saving a night.

## What to send back

| | |
| --- | --- |
| Phone and browser | model, OS version, browser and version |
| Device check | each line, with ticks and warnings |
| Status reached | the last status-line message, and the band used |
| Your count vs the app | breaths you counted in the minute, and the app's number |
| Breath hold | did the trace go flat? yes / no / unsure |
| Diagnostic file | the saved `.json` |

## What the numbers mean

- **Echo above background** under 20 dB, or **Loudness per kHz** with the sonar band much lower than its neighbours: the speaker or microphone is weak at these frequencies; try the Strong band or a higher volume.
- **Mic processing** on: the browser left echo cancelling or noise suppression on, which can remove the echo. Try another browser.
- **Audio glitches** over 10 a minute: the phone drops audio blocks often; the tracker tolerates this, but say so.

Sonar Sleep is not a medical device; this test checks the measurement, not anyone's health.
