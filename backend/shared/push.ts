// Browser push subscriptions (ADR 0014).
import type { PushSubscription } from './api.ts'

/** Push services of the browsers. The endpoint comes from the client, so nothing else is ever called (SSRF). */
const PUSH_HOST =
  /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))$/

const bytes = (value: unknown): number =>
  typeof value === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(value) ? Buffer.from(value, 'base64url').length : 0

export const isPushEndpoint = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && url.port === '' && !url.username && PUSH_HOST.test(url.hostname)
}

/** The subscription from a request body, or an error message for a 400. */
export const parsePushSubscription = (body: Record<string, unknown> | string): PushSubscription | string => {
  if (typeof body === 'string') return body
  const { endpoint } = body
  const { p256dh, auth } = (body.keys ?? {}) as Record<string, unknown>
  if (!isPushEndpoint(endpoint)) return 'endpoint must be the URL of a known push service'
  // Sizes from RFC 8291: uncompressed P-256 point and 16 byte secret.
  if (bytes(p256dh) !== 65 || bytes(auth) !== 16) return 'keys.p256dh and keys.auth must be valid push keys'
  return { endpoint, keys: { p256dh: p256dh as string, auth: auth as string } }
}
