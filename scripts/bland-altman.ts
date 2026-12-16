// Agreement between Sonar Sleep's breathing rate and a reference recording,
// minute by minute, the Bland–Altman way: the mean difference (bias) and the
// 95% limits of agreement. The protocol is in docs/validation.md.
//
// Usage: node scripts/bland-altman.ts <nights.json> <reference.csv> [--offset <s>] [--svg <file>]
//   nights.json    one night (Report → Export data) or several (Settings → Export all nights)
//   reference.csv  one breath per line (its time), or "time,rate" lines from a chest belt;
//                  times as ISO 8601 or Unix seconds, header lines are skipped
//   --offset <s>   seconds to add to the reference times so they match the phone's clock
//   --svg <file>   also draw the Bland–Altman plot
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

type Night = { startedAt: string; summary: { perMinute: (number | null)[] } }
/** Breath times, or [time, breaths per minute] samples; times in Unix seconds. */
export type Reference = { breaths: number[] } | { rates: [number, number][] }
type Pair = [app: number, reference: number]

const toSeconds = (v: string) => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v) : Date.parse(v) / 1000)

export function parseReference(csv: string, offset = 0): Reference {
  const rows = csv
    .split(/\r?\n/)
    .map((line) => line.split(',').map((c) => c.trim()))
    .filter((cells) => cells[0] && Number.isFinite(toSeconds(cells[0])))
  if (rows.some((cells) => cells.length > 1 && cells[1] !== '')) return { rates: rows.map((c) => [toSeconds(c[0]) + offset, Number(c[1])]) }
  return { breaths: rows.map((c) => toSeconds(c[0]) + offset).sort((a, b) => a - b) }
}

/** The reference rate over the minute starting at `from`, or null where the reference doesn't cover it. */
export function referenceRate(ref: Reference, from: number): number | null {
  const inMinute = (t: number) => t >= from && t < from + 60
  if ('rates' in ref) {
    const r = ref.rates.filter(([t]) => inMinute(t)).map(([, v]) => v)
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : null
  }
  const b = ref.breaths.filter(inMinute)
  // Breaths per minute from the intervals between breaths; needs most of the minute.
  return b.length >= 3 && b.at(-1)! - b[0] >= 30 ? (60 * (b.length - 1)) / (b.at(-1)! - b[0]) : null
}

/** The minutes both the app and the reference measured, as [app, reference] rates. */
export function pairs(night: Night, ref: Reference): Pair[] {
  const start = Date.parse(night.startedAt) / 1000
  const out: Pair[] = []
  night.summary.perMinute.forEach((app, m) => {
    const r = app === null ? null : referenceRate(ref, start + 60 * m)
    if (app !== null && r !== null) out.push([app, r])
  })
  return out
}

/**
 * Bias and 95% limits of agreement over several nights. Minutes from the same
 * night are not independent, so the spread of the differences adds the
 * between-night and within-night variances (Bland & Altman 2007, several
 * measurements per subject, true value varying).
 */
export function agreement(nights: Pair[][]) {
  const groups = nights.map((ps) => ps.map(([a, r]) => a - r)).filter((d) => d.length)
  const all = groups.flat()
  const n = all.length
  const k = groups.length
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  const bias = mean(all)
  let variance: number
  if (k < 2) variance = all.reduce((s, d) => s + (d - bias) ** 2, 0) / Math.max(1, n - 1)
  else {
    const within = groups.reduce((s, g) => s + g.reduce((t, d) => t + (d - mean(g)) ** 2, 0), 0) / Math.max(1, n - k)
    const between = groups.reduce((s, g) => s + g.length * (mean(g) - bias) ** 2, 0) / (k - 1)
    const perNight = (n * n - groups.reduce((s, g) => s + g.length ** 2, 0)) / ((k - 1) * n)
    variance = Math.max(0, (between - within) / perNight) + within
  }
  const sd = Math.sqrt(variance)
  const share = (limit: number) => all.filter((d) => Math.abs(d) <= limit).length / n
  return { nights: k, minutes: n, bias, sd, lower: bias - 1.96 * sd, upper: bias + 1.96 * sd, meanAbs: mean(all.map(Math.abs)), within1: share(1), within2: share(2) }
}

/** The Bland–Altman plot: difference against mean, with the bias and the limits of agreement. */
export function plot(points: Pair[], a: ReturnType<typeof agreement>): string {
  const W = 640, H = 420, L = 56, R = 16, T = 16, B = 44
  const xs = points.map(([p, r]) => (p + r) / 2)
  const ys = points.map(([p, r]) => p - r)
  const [x0, x1] = [Math.floor(Math.min(...xs)) - 1, Math.ceil(Math.max(...xs)) + 1]
  const [y0, y1] = [Math.floor(Math.min(a.lower, ...ys)) - 1, Math.ceil(Math.max(a.upper, ...ys)) + 1]
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R)
  const Y = (v: number) => T + ((y1 - v) / (y1 - y0)) * (H - T - B)
  const line = (v: number, label: string, dash: string) =>
    `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#555" stroke-dasharray="${dash}"/><text x="${W - R}" y="${Y(v) - 4}" text-anchor="end">${label} ${v.toFixed(2)}</text>`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="sans-serif" font-size="12">`,
    `<rect width="${W}" height="${H}" fill="#fff"/>`,
    ...points.map((_, i) => `<circle cx="${X(xs[i]).toFixed(1)}" cy="${Y(ys[i]).toFixed(1)}" r="2.5" fill="#0d8f6f" fill-opacity="0.45"/>`),
    line(a.bias, 'bias', ''),
    line(a.upper, 'upper limit', '6 4'),
    line(a.lower, 'lower limit', '6 4'),
    `<line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#000"/><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#000"/>`,
    `<text x="${L}" y="${H - B + 16}">${x0}</text><text x="${W - R}" y="${H - B + 16}" text-anchor="end">${x1}</text>`,
    `<text x="${L - 6}" y="${Y(y1) + 4}" text-anchor="end">${y1}</text><text x="${L - 6}" y="${Y(y0)}" text-anchor="end">${y0}</text>`,
    `<text x="${(L + W - R) / 2}" y="${H - 10}" text-anchor="middle">Mean of app and reference (breaths/min)</text>`,
    `<text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">App minus reference (breaths/min)</text>`,
    '</svg>',
  ].join('\n')
}

function main(args: string[]) {
  const [nightsFile, refFile] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
  const flag = (name: string) => args[args.indexOf(name) + 1]
  if (!nightsFile || !refFile) {
    console.error('Usage: node scripts/bland-altman.ts <nights.json> <reference.csv> [--offset <s>] [--svg <file>]')
    process.exit(1)
  }
  const exported = JSON.parse(readFileSync(nightsFile, 'utf8')) as Night | Night[]
  const nights = Array.isArray(exported) ? exported : [exported]
  const ref = parseReference(readFileSync(refFile, 'utf8'), args.includes('--offset') ? Number(flag('--offset')) : 0)
  const perNight = nights.map((n) => pairs(n, ref)).filter((p) => p.length)
  if (!perNight.length) {
    console.error('No minute has both an app rate and a reference rate. Check the files and --offset.')
    process.exit(1)
  }
  const f = (v: number) => v.toFixed(2)
  for (const [i, p] of perNight.entries()) {
    const a = agreement([p])
    console.log(`night ${i + 1}: ${a.minutes} minutes, bias ${f(a.bias)}, limits ${f(a.lower)} to ${f(a.upper)}`)
  }
  const a = agreement(perNight)
  console.log(`\nAll nights: ${a.nights} nights, ${a.minutes} minutes`)
  console.log(`bias (app − reference) ${f(a.bias)} breaths/min, SD ${f(a.sd)}`)
  console.log(`95% limits of agreement ${f(a.lower)} to ${f(a.upper)} breaths/min`)
  console.log(`mean absolute difference ${f(a.meanAbs)}; within ±1: ${Math.round(a.within1 * 100)}%, within ±2: ${Math.round(a.within2 * 100)}%`)
  if (args.includes('--svg')) {
    writeFileSync(flag('--svg'), plot(perNight.flat(), a))
    console.log(`plot written to ${flag('--svg')}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
