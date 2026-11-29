// Per-device preferences, kept in localStorage and shared live across screens.
import type { SonarBand } from '../sonar/engine.ts'
import { createStore } from './store.ts'

export type Settings = { wake: string; alarm: boolean; gain: number; reminder: string; band: SonarBand }

const KEY = 'settings'
const DEFAULTS: Settings = { wake: '07:00', alarm: true, gain: 0.6, reminder: '22:30', band: 'silent' }

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

export const settings = createStore<Settings>(load())

export function updateSettings(patch: Partial<Settings>) {
  settings.set((s) => ({ ...s, ...patch }))
  try {
    localStorage.setItem(KEY, JSON.stringify(settings.get()))
  } catch {
    // storage blocked (private mode); settings stay in memory
  }
}
