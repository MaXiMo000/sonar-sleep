export const fmtDur = (sec: number) => {
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}
export const fmtClock = (d: Date | number | string) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const fmtDay = (d: Date | number | string) => new Date(d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
export const fmtSec = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`)
