// A shareable 4:5 image of one night: the breathing ridgeline plus headline numbers.
import { drawRidges, ridgeData } from '../components/Ridgeline.tsx'
import { decodeWave, severity, type Night } from '../sonar/night.ts'
import { downloadBlob } from './download.ts'
import { fmtDay, fmtDur } from './format.ts'

const W = 1080, H = 1350, PAD = 84

export async function renderPoster(night: Night): Promise<Blob> {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const bg = '#06080f', ink = '#edf0f7', muted = '#9aa3b8', accent = '#6ff0c8', warn = '#ffb86b'
  const glow = ctx.createRadialGradient(W / 2, -200, 0, W / 2, -200, H)
  glow.addColorStop(0, '#1d2547')
  glow.addColorStop(1, bg)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.fillStyle = muted
  ctx.font = '500 34px Inter Variable, system-ui'
  ctx.fillText(`${fmtDay(night.startedAt)} · ${fmtDur(night.summary.tracked)}`, PAD, PAD + 30)
  ctx.fillStyle = ink
  ctx.font = '400 92px Fraunces Variable, Georgia, serif'
  ctx.fillText('My night, breath', PAD, PAD + 150)
  ctx.fillText('by breath.', PAD, PAD + 250)

  const data = ridgeData(decodeWave(night.wave), night.summary.events, night.startedAt)
  drawRidges(ctx, { x: PAD, y: PAD + 300, w: W - 2 * PAD, h: H - PAD - 300 - 270 }, data, { bg, line: accent, event: warn, label: muted }, 22)

  const s = night.summary
  const stats: [string, string][] = [
    [s.rate ? `${s.rate.avg}` : '–', 'breaths / min'],
    [s.eventsPerHour !== null ? `${s.eventsPerHour}` : '–', `events / h · ${severity(s.eventsPerHour).label.toLowerCase()}`],
  ]
  stats.forEach(([value, label], i) => {
    const x = PAD + i * ((W - 2 * PAD) / 2)
    ctx.fillStyle = ink
    ctx.font = '300 84px Fraunces Variable, Georgia, serif'
    ctx.fillText(value, x, H - PAD - 60)
    ctx.fillStyle = muted
    ctx.font = '500 28px Inter Variable, system-ui'
    ctx.fillText(label, x, H - PAD - 12)
  })
  ctx.fillStyle = accent
  ctx.font = '600 26px Inter Variable, system-ui'
  ctx.textAlign = 'right'
  ctx.fillText('Sonar Sleep', W - PAD, PAD + 30)

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png'))
}

/** Opens the system share sheet with the poster, or downloads it where sharing files isn't supported. */
export async function sharePoster(night: Night) {
  const blob = await renderPoster(night)
  const file = new File([blob], `sonar-sleep-${night.startedAt.slice(0, 10)}.png`, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: 'My night with Sonar Sleep' }).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e
    })
    return
  }
  downloadBlob(file.name, blob)
}
