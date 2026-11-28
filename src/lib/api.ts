import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { allNights, deleteLocalNight, putNight, type LocalNight } from './db.ts'
import { createStore } from './store.ts'
import type { Night } from '../sonar/night.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'You are offline')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'Request failed')
  return data as T
}

export type User = { id: string; name: string }
export const account = createStore<{ user: User | null; pushKey: string | null; loaded: boolean; online: boolean }>({
  user: null,
  pushKey: null,
  loaded: false,
  online: true,
})

export async function refreshAccount() {
  try {
    const me = await call<{ user: User | null; pushKey: string | null }>('GET', '/api/me')
    account.set({ ...me, loaded: true, online: true })
    if (me.user) void sync()
  } catch {
    account.set((a) => ({ ...a, loaded: true, online: false }))
  }
}

export async function signUp(name: string) {
  const optionsJSON = await call<Parameters<typeof startRegistration>[0]['optionsJSON']>('POST', '/api/auth/register/options', { name })
  const cred = await startRegistration({ optionsJSON })
  const { user } = await call<{ user: User }>('POST', '/api/auth/register/verify', cred)
  account.set((a) => ({ ...a, user }))
  await sync()
}

export async function signIn() {
  const optionsJSON = await call<Parameters<typeof startAuthentication>[0]['optionsJSON']>('POST', '/api/auth/login/options', {})
  const cred = await startAuthentication({ optionsJSON })
  const { user } = await call<{ user: User }>('POST', '/api/auth/login/verify', cred)
  account.set((a) => ({ ...a, user }))
  await sync()
}

export async function signOut() {
  await call('POST', '/api/auth/logout', {})
  account.set((a) => ({ ...a, user: null }))
}

export async function deleteAccount() {
  await call('DELETE', '/api/me')
  account.set((a) => ({ ...a, user: null }))
}

const toServer = ({ synced: _s, partial: _p, ...n }: LocalNight): Night => n

/** Two-way merge: upload nights this device has that the server lacks, download the rest. */
export async function sync() {
  if (!account.get().user) return
  const [{ nights: remote }, local] = await Promise.all([call<{ nights: { id: string }[] }>('GET', '/api/nights'), allNights()])
  const remoteIds = new Set(remote.map((r) => r.id))
  const localIds = new Set(local.map((n) => n.id))
  for (const n of local) {
    if (n.partial || (n.synced && remoteIds.has(n.id))) continue
    await call('PUT', `/api/nights/${n.id}`, toServer(n))
    await putNight({ ...n, synced: true })
  }
  for (const r of remote) {
    if (localIds.has(r.id)) continue
    const n = await call<Night>('GET', `/api/nights/${r.id}`)
    await putNight({ ...n, synced: true })
  }
  nightsChanged.set((v) => v + 1)
}

export async function removeNight(id: string) {
  if (account.get().user) await call('DELETE', `/api/nights/${id}`)
  await deleteLocalNight(id)
  nightsChanged.set((v) => v + 1)
}

/** Bumped whenever the local night list changes. */
export const nightsChanged = createStore(0)

export const subscribePush = (subscription: PushSubscriptionJSON, reminder: string | null) =>
  call('POST', '/api/push/subscribe', { subscription, reminder, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
export const unsubscribePush = (endpoint: string) => call('POST', '/api/push/unsubscribe', { endpoint })
export const testPush = () => call('POST', '/api/push/test', {})
