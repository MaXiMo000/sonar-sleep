// Renders the app icons (sonar arcs on night blue) to PNG without any image library.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const BG = [6, 8, 15], FG = [111, 240, 200]

function crc32(buf: Buffer) {
  let c = ~0
  for (const b of buf) {
    c ^= b
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** coverage in 0..1 of the icon shape at (x, y) in unit coordinates. */
function shape(x: number, y: number, mono: boolean) {
  const cx = 0.5, cy = 0.6
  const d = Math.hypot(x - cx, y - cy)
  const above = y < cy + 0.005
  let a = 0
  if (d < 0.065) a = 1
  const rings = [0.19, 0.31, 0.43]
  rings.forEach((r, i) => {
    const t = 1 - Math.min(1, Math.abs(d - r) / 0.032)
    if (above && t > 0) a = Math.max(a, Math.min(1, t * 1.8) * (mono ? 1 : [1, 0.62, 0.32][i]))
  })
  return a
}

function png(size: number, opts: { pad?: number; mono?: boolean; transparent?: boolean } = {}) {
  const pad = opts.pad ?? 0
  const raw = Buffer.alloc(size * (size * 4 + 1))
  const ss = 3
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      let a = 0
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const u = ((x + (sx + 0.5) / ss) / size - pad) / (1 - 2 * pad)
          const v = ((y + (sy + 0.5) / ss) / size - pad) / (1 - 2 * pad)
          a += shape(u, v, !!opts.mono)
        }
      a /= ss * ss
      const o = y * (size * 4 + 1) + 1 + x * 4
      const fg = opts.mono ? [255, 255, 255] : FG
      if (opts.transparent) {
        raw.set([fg[0], fg[1], fg[2], Math.round(a * 255)], o)
      } else {
        for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] + (fg[c] - BG[c]) * a)
        raw[o + 3] = 255
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const out = 'public/icons/'
writeFileSync(out + 'icon-192.png', png(192, { pad: 0.06 }))
writeFileSync(out + 'icon-512.png', png(512, { pad: 0.06 }))
writeFileSync(out + 'maskable-512.png', png(512, { pad: 0.16 }))
writeFileSync(out + 'apple-touch-icon.png', png(180, { pad: 0.08 }))
writeFileSync(out + 'badge-96.png', png(96, { mono: true, transparent: true, pad: 0.04 }))
console.log('icons written')
