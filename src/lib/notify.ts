import { account, subscribePush, unsubscribePush } from './api.ts'
import { createStore } from './store.ts'

export type InstallEvent = Event & { prompt: () => Promise<void> }
/** Chrome's deferred install prompt, if the browser offered one. */
export const installPrompt = createStore<InstallEvent | null>(null)

export const notificationsSupported = () => 'Notification' in window && 'serviceWorker' in navigator
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export async function askPermission() {
  if (!notificationsSupported()) return 'denied' as NotificationPermission
  return Notification.permission === 'default' ? Notification.requestPermission() : Notification.permission
}

/** Shows a notification from the service worker (works while the page is backgrounded). */
export async function notifyLocal(title: string, body: string, url = '/#/tonight', tag = 'sonar') {
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  const reg = await navigator.serviceWorker.ready
  await reg.showNotification(title, { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url } })
}

const keyBytes = (b64: string) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

/** Subscribes this device to bedtime reminders at `reminder` (HH:MM local time). */
export async function enableReminders(reminder: string) {
  const key = account.get().pushKey
  if (!key) throw new Error('Reminders are not set up on this server')
  if ((await askPermission()) !== 'granted') throw new Error('Notifications are blocked for this site')
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }))
  await subscribePush(sub.toJSON(), reminder)
}

export async function disableReminders() {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  await unsubscribePush(sub.endpoint).catch(() => {})
  await sub.unsubscribe()
}

export async function remindersOn() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false
  const reg = await navigator.serviceWorker.ready
  return !!(await reg.pushManager.getSubscription())
}
