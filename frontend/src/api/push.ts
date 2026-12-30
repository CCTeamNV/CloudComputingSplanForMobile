// Opt-in to push messages for cancelled sessions, per device (ADR 0014).
import { appConfig, apiFetch } from './client'

/** Not on iPhones outside the installed app, and not without a service worker (dev server). */
export const pushSupported = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** The browser wants the raw P-256 point: the last 65 bytes of the PEM's DER content. */
export const pushKey = (pem: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0)).slice(-65)

const registration = () => navigator.serviceWorker.getRegistration()

export const currentPush = async (): Promise<PushSubscription | null> =>
  pushSupported() ? ((await (await registration())?.pushManager.getSubscription()) ?? null) : null

const send = async (method: 'PUT' | 'DELETE', body: unknown): Promise<void> => {
  const res = await apiFetch('/me/push-subscriptions', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status !== 204) throw new Error(`HTTP ${res.status}`)
}

/** Asks for permission (call it from a tap); false if the user or the browser refuses. */
export async function enablePush(): Promise<boolean> {
  if ((await Notification.requestPermission()) !== 'granted') return false
  const worker = await registration()
  if (!worker) throw new Error('no service worker')
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: pushKey(appConfig().pushPublicKey!),
  })
  try {
    await send('PUT', subscription.toJSON())
  } catch (err) {
    await subscription.unsubscribe() // the switch must not claim more than the server knows
    throw err
  }
  return true
}

/** Browser first: from then on nothing arrives, even if the server cannot be reached. */
export async function disablePush(): Promise<void> {
  const subscription = await currentPush()
  if (!subscription) return
  await subscription.unsubscribe()
  await send('DELETE', { endpoint: subscription.endpoint })
}
