# Validation protocol: breathing rate against a reference

The test suite shows the signal processing works on simulated rooms and nights (see the README's Tests section). It cannot show how well the app measures a real person in a real bedroom. This protocol does that for one setup: five nights of the app's per-minute breathing rate compared with a reference, analysed with a Bland–Altman plot.

It is a technical check of one measurement, not a clinical study. Sonar Sleep is not a medical device, and nothing here turns it into one.

## Question

How closely does the app's breathing rate, minute by minute, agree with a reference measurement of the same minutes, and for what share of the night does the app report a rate at all?

Secondary, exploratory: do the app's dips line up with visibly shallower breathing in the reference?

## Equipment

- The phone, with the app installed from the live site. Write down the model, OS version, browser, sonar band and chirp volume.
- One reference, recording with timestamps:
  - **A respiratory effort belt** around the chest (inductance or force sensor), exporting either the time of each breath or a breathing rate with timestamps. Many belts export a rate column; if yours only gives the raw trace, mark each inhalation peak.
  - **Or an infrared or night-mode video** of the chest. Count breaths afterwards by noting the time of each inhalation (playing back at 2× and tapping a key works). If a whole night is too long, count at least ten spread-out 5-minute stretches per night, chosen before watching.
- Both clocks on network time.

## Each night (five nights)

1. Put the phone at mattress height, 0.5–1 m from the chest, facing it, plugged in, volume up. Use the same setup on at least three nights; if you vary something (distance, band, sleeping position), vary one thing per night and record it.
2. Start the reference recording.
3. Start the night in the app and check the Live screen says "Locked on", then tap **Sleep now**.
4. Lying still, hold your breath for about 20 seconds, then breathe normally. The pause shows up in both recordings and confirms the clocks agree.
5. Sleep as usual. In the morning note bedtime, wake time, anything unusual (waking up, a partner or pet in the bed, a fan or heater running), and any warning the app showed.
6. Export the night (Report → **Export data**) and the reference data.

Decide on exclusions before looking at the results, and report every one with its reason: for example, a night where the reference failed. Don't drop nights for disagreeing.

## Analysis

The reference file is a CSV with one row per breath (its time), or `time,rate` rows from a belt. Times are ISO 8601 with a time zone (`2026-12-01T23:14:05Z`) or Unix seconds; a header row is fine. Combine all five nights into one file of nights (Settings → **Export all nights**) and one reference file.

```bash
node scripts/bland-altman.ts nights.json reference.csv --svg bland-altman.svg
```

If the breath hold shows the reference clock is off by a few seconds, pass `--offset <seconds>` (added to the reference times).

For each minute of each night where both measured a rate, the script takes the app's rate and the reference's rate over the same minute (from breath intervals, or the mean of the belt's samples). It reports, per night and overall:

- **Minutes compared**, and so the share of the night the app measured.
- **Bias:** the mean of app minus reference.
- **95% limits of agreement:** bias ± 1.96 SD of the differences. Minutes from one night are not independent, so the SD combines the between-night and within-night variance (Bland and Altman, 2007, several measurements per subject).
- **Mean absolute difference**, and the share of minutes within ±1 and ±2 breaths/min.

The plot shows each minute's difference against the mean of the two methods, with the bias and both limits.

## Targets

Set these before the first night. Suggested: bias within ±0.5 breaths/min, 95% limits within ±2 breaths/min, and a rate for at least 70% of the minutes in bed.

## Report

Publish the per-night table, the overall numbers, the plot, the phone and setup, the reference used, every exclusion, and the targets with whether they were met.

## Limits

- One person and one phone: the result describes that setup, not how the app does for people in general.
- Breathing rate only. The app measures chest movement, not airflow, so its dips are not apneas or hypopneas, and agreement here says nothing about those.
- A belt also measures movement, and counting video by eye has its own error; report which reference was used.

## References

- J. M. Bland and D. G. Altman, "Statistical methods for assessing agreement between two methods of clinical measurement", *The Lancet*, 1986.
- J. M. Bland and D. G. Altman, "Agreement between methods of measurement with multiple observations per individual", *Journal of Biopharmaceutical Statistics* 17(4), 2007.
