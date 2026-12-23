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
export const account = createStore<{
  user: Profile | null
  pushKey: string | null
  googleSignIn: boolean
  /** False on a demo server: no sign-in, sync or reminders. */
  accounts: boolean
  loaded: boolean
  online: boolean
}>({ user: null, pushKey: null, googleSignIn: false, accounts: true, loaded: false, online: true })

/** Loads the signed-in profile and server features, then syncs nights. */
export async function refreshAccount() {
  try {
    const me = await call<{ user: Profile | null; pushKey: string | null; googleSignIn: boolean; accounts: boolean }>('GET', '/api/me')
    account.set({ ...me, loaded: true, online: true })
    if (me.user) void sync().catch(() => {})
  } catch (e) {
    // No API at all (the app served as static files) means no accounts, not offline.
    if (e instanceof ApiError && e.status === 404) account.set((a) => ({ ...a, accounts: false, loaded: true, online: true }))
    else account.set((a) => ({ ...a, loaded: true, online: false }))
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

// Nights keep their owner after sign-out, so they never sync to whoever signs in next.
const leave = () => account.set((a) => ({ ...a, user: null }))

export async function signOut() {
  await call('POST', '/api/auth/logout', {})
  leave()
}

export async function deleteAccount() {
  await call('DELETE', '/api/me')
  leave()
}

const toServer = ({ owner: _o, synced: _s, partial: _p, ...n }: LocalNight): Night => n

/** Two-way merge with the server; see planSync for the rules. */
export async function sync() {
  const user = account.get().user?.id
  if (!user) return
  const [remote, local] = await Promise.all([call<{ nights: { id: string }[]; deleted: string[] }>('GET', '/api/nights'), allNights()])
  const plan = planSync(local, { ids: new Set(remote.nights.map((r) => r.id)), deleted: new Set(remote.deleted) }, user)
  const byId = new Map(local.map((n) => [n.id, n]))
  const own = (id: string) => putNight({ ...byId.get(id)!, owner: user, synced: true })
  // Requests carry whoever is signed in now: stop if that changed, so nights never reach another account.
  const still = () => account.get().user?.id === user
  for (const id of plan.upload) {
    if (!still()) break
    await call('PUT', `/api/nights/${id}`, toServer(byId.get(id)!))
    await own(id)
  }
  for (const id of plan.tag) await own(id)
  for (const id of plan.drop) await deleteLocalNight(id)
  for (const id of plan.download) {
    if (!still()) break
    await putNight({ ...(await call<Night>('GET', `/api/nights/${id}`)), owner: user, synced: true })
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
