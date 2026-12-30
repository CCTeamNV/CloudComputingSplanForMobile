import { beforeEach, expect, test, vi } from 'vitest'

const apiFetch = vi.fn()
// format of Terraform's public_key_pem
const pem =
  '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEh6zKRJyp9nD2U/8DnD1ou+EcHWuS\nNnTzsJVLZPJctAyjXFqTdNM/ALTtR2Po4c04yZDqO0Mcl6rk18mBOT/+BA==\n-----END PUBLIC KEY-----\n'
vi.mock('./client', () => ({
  apiFetch: (path: string, init: RequestInit) => apiFetch(path, init),
  appConfig: () => ({ pushPublicKey: pem }),
}))
const { disablePush, enablePush, pushKey } = await import('./push')

const endpoint = 'https://fcm.googleapis.com/fcm/send/x'
const subscription = { endpoint, toJSON: () => ({ endpoint, keys: {} }), unsubscribe: vi.fn(async () => true) }
const subscribe = vi.fn(async () => subscription)
let permission: NotificationPermission

beforeEach(() => {
  vi.clearAllMocks()
  permission = 'granted'
  const pushManager = { subscribe, getSubscription: async () => subscription }
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager }) } })
  vi.stubGlobal('Notification', { requestPermission: async () => permission })
  vi.stubGlobal('window', { PushManager: {}, Notification: {} })
})

test('the key from config.json becomes an uncompressed P-256 point', () => {
  expect(pushKey(pem)).toHaveLength(65)
  expect(pushKey(pem)[0]).toBe(4)
})

test('without permission nothing is subscribed or sent', async () => {
  permission = 'denied'
  expect(await enablePush()).toBe(false)
  expect(subscribe).not.toHaveBeenCalled()
  expect(apiFetch).not.toHaveBeenCalled()
})

test('opt-in is stored on the server, and undone on the device if that fails', async () => {
  apiFetch.mockResolvedValue({ status: 204 })
  expect(await enablePush()).toBe(true)
  expect(apiFetch.mock.calls[0]).toMatchObject(['/me/push-subscriptions', { method: 'PUT' }])
  expect(subscription.unsubscribe).not.toHaveBeenCalled()

  apiFetch.mockResolvedValue({ status: 500 })
  await expect(enablePush()).rejects.toThrow('HTTP 500')
  expect(subscription.unsubscribe).toHaveBeenCalledOnce()
})

test('opt-out stops the device even when the server cannot be reached', async () => {
  apiFetch.mockRejectedValue(new TypeError('offline'))
  await expect(disablePush()).rejects.toThrow('offline')
  expect(subscription.unsubscribe).toHaveBeenCalledOnce()
})
