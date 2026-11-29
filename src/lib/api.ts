import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { allNights, deleteLocalNight, putNight, type LocalNight } from './db.ts'
import { planSync } from './syncPlan.ts'
import { createStore } from './store.ts'
import type { Night } from '../sonar/night.ts'

class ApiError extends Error {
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

export type Profile = { id: string; name: string; email: string | null; passkeys: number; google: boolean }
export const account = createStore<{ user: Profile | null; pushKey: string | null; googleSignIn: boolean; loaded: boolean; online: boolean }>({
  user: null,
  pushKey: null,
  googleSignIn: false,
  loaded: false,
  online: true,
})

/** Loads the signed-in profile and server features, then syncs nights. */
export async function refreshAccount() {
  try {
    const me = await call<{ user: Profile | null; pushKey: string | null; googleSignIn: boolean }>('GET', '/api/me')
    account.set({ ...me, loaded: true, online: true })
    if (me.user) void sync().catch(() => {})
  } catch {
    account.set((a) => ({ ...a, loaded: true, online: false }))
  }
}

type RegistrationJSON = Parameters<typeof startRegistration>[0]['optionsJSON']

/** Creates a passkey: a new account when signed out (`name` required), or another passkey for the current one. */
export async function registerPasskey(name?: string) {
  const optionsJSON = await call<RegistrationJSON>('POST', '/api/auth/register/options', name === undefined ? {} : { name })
  const cred = await startRegistration({ optionsJSON })
  await call('POST', '/api/auth/register/verify', cred)
  await refreshAccount()
}

export async function signInWithPasskey() {
  const optionsJSON = await call<Parameters<typeof startAuthentication>[0]['optionsJSON']>('POST', '/api/auth/login/options', {})
  const cred = await startAuthentication({ optionsJSON })
  await call('POST', '/api/auth/login/verify', cred)
  await refreshAccount()
}

/** Leaves the app for Google's sign-in page; it returns to #/account/<status>. */
export function signInWithGoogle() {
  location.assign('/api/auth/google/start')
}

/** After leaving an account, this device's nights are local-only again. */
async function detach() {
  account.set((a) => ({ ...a, user: null }))
  for (const n of await allNights()) if (n.synced) await putNight({ ...n, synced: false })
}

export async function signOut() {
  await call('POST', '/api/auth/logout', {})
  await detach()
}

export async function deleteAccount() {
  await call('DELETE', '/api/me')
  await detach()
}

const toServer = ({ synced: _s, partial: _p, ...n }: LocalNight): Night => n

/** Two-way merge with the server; see planSync for the rules. */
export async function sync() {
  if (!account.get().user) return
  const [{ nights: remote }, local] = await Promise.all([call<{ nights: { id: string }[] }>('GET', '/api/nights'), allNights()])
  const plan = planSync(local, new Set(remote.map((r) => r.id)))
  const byId = new Map(local.map((n) => [n.id, n]))
  for (const id of plan.upload) {
    const n = byId.get(id)!
    await call('PUT', `/api/nights/${id}`, toServer(n))
    await putNight({ ...n, synced: true })
  }
  for (const id of plan.drop) await deleteLocalNight(id)
  for (const id of plan.download) await putNight({ ...(await call<Night>('GET', `/api/nights/${id}`)), synced: true })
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
