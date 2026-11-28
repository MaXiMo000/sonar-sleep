import { useEffect, useRef } from 'react'

const TOKENS = ['bg', 'surface', 'text', 'line', 'faint', 'accent', 'warn'] as const
type Theme = Record<(typeof TOKENS)[number], string>

let cached: Theme | null = null
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => resetTheme())

/** Clears cached colours; call when the theme tokens change. */
export function resetTheme() {
  cached = null
}

/** Theme colours for canvas drawing, read from CSS tokens once and cached. */
export function theme(): Theme {
  if (!cached) {
    const style = getComputedStyle(document.documentElement)
    cached = Object.fromEntries(TOKENS.map((t) => [t, style.getPropertyValue(`--${t}`).trim()])) as Theme
  }
  return cached
}

/**
 * Sizes a canvas to its CSS box at device pixel ratio and calls draw on
 * resize, when deps change, and every frame if `animate` is set.
 */
export function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[], animate = false) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let raf = 0
    const paint = () => {
      const dpr = window.devicePixelRatio || 1
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      drawRef.current(ctx, w, h)
      if (animate) raf = requestAnimationFrame(paint)
    }
    const ro = new ResizeObserver(() => { if (!animate) paint() })
    ro.observe(canvas)
    paint()
    return () => { ro.disconnect(); cancelAnimationFrame(raf) }
  }, [animate, ...deps])
  return ref
}
