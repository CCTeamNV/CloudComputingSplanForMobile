import { beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, generateKeyPairSync } from 'node:crypto'
import type { DynamoDBRecord } from 'aws-lambda'
import * as webpush from 'web-push'
import { db } from '../../shared/db.ts'
import { cancellationOf, handler, push, ssm, vapidKeys } from './index.ts'

process.env.TABLE_NAME = 'table'
process.env.APP_URL = 'https://d111.cloudfront.net'
process.env.PUSH_KEY_PARAM = '/splan-test/push-signing-key'

const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  .privateKey.export({ type: 'sec1', format: 'pem' }) // the format of Terraform's tls_private_key
  .toString()

const record = (before: boolean | null, after: boolean, start = '2099-12-14T07:00:00.000Z', sk = 'SESSION#s1') =>
  ({
    dynamodb: {
      Keys: { PK: { S: 'COURSE#cc' }, SK: { S: sk } },
      OldImage: before === null ? undefined : { cancelled: { BOOL: before } },
      NewImage: { cancelled: { BOOL: after }, start: { S: start }, courseName: { S: 'Cloud Computing' } },
    },
  }) as unknown as DynamoDBRecord

type Item = { PK: string; SK: string; GSI3PK?: string; endpoint?: string; keys?: object }
let table: Item[]
let sent: { endpoint: string; message: Record<string, string> }[]
let answers: Record<string, number>

const device = (user: string, name: string): Item => ({
  PK: `USER#${user}`,
  SK: `PUSH#${name}`,
  endpoint: `https://fcm.googleapis.com/${name}`,
  keys: {},
})

beforeEach(() => {
  table = [
    { PK: 'USER#a', SK: 'SUB#cc', GSI3PK: 'SUBSCRIBERS#cc' },
    device('a', 'phone'),
    device('a', 'laptop'),
    { PK: 'USER#no-opt-in', SK: 'SUB#cc', GSI3PK: 'SUBSCRIBERS#cc' },
    { PK: 'USER#other-course', SK: 'SUB#swa', GSI3PK: 'SUBSCRIBERS#swa' },
    device('other-course', 'other'),
  ]
  sent = []
  answers = {}
  mock.method(ssm, 'send', async () => ({ Parameter: { Value: pem } }))
  mock.method(db, 'send', async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
    if (cmd.constructor.name === 'DeleteCommand') {
      const key = cmd.input.Key as Item
      table = table.filter((i) => i.PK !== key.PK || i.SK !== key.SK)
      return {}
    }
    const v = cmd.input.ExpressionAttributeValues as Record<string, string>
    return {
      Items: table.filter((i) =>
        cmd.input.IndexName === 'GSI3' ? i.GSI3PK === v[':pk'] : i.PK === v[':pk'] && i.SK.startsWith(v[':sub']),
      ),
    }
  })
  mock.method(push, 'send', async ({ endpoint }: { endpoint: string }, message: string) => {
    const statusCode = answers[endpoint.split('/').pop()!]
    if (statusCode) throw Object.assign(new Error('rejected'), { statusCode })
    sent.push({ endpoint, message: JSON.parse(message) })
  })
})

test('a cancellation reaches every device of subscribers who opted in, and nobody else', async () => {
  await handler({ Records: [record(false, true)] })
  assert.deepEqual(sent.map((s) => s.endpoint.split('/').pop()).sort(), ['laptop', 'phone'])
  assert.deepEqual(sent[0].message, {
    title: 'Cloud Computing fällt aus',
    body: 'Mo., 14.12., 08:00 Uhr',
    day: '2099-12-14',
    tag: 'SESSION#s1',
  })
})

test('only a future session going from taking place to cancelled counts', () => {
  const now = new Date('2099-12-14T06:59:00Z')
  assert.ok(cancellationOf(record(false, true), now))
  assert.equal(cancellationOf(record(true, true), now), undefined)
  assert.equal(cancellationOf(record(true, false), now), undefined)
  assert.equal(cancellationOf(record(null, true), now), undefined)
  assert.equal(cancellationOf(record(false, true, undefined, 'META'), now), undefined)
  assert.equal(cancellationOf(record(false, true), new Date('2099-12-14T07:00:00Z')), undefined)
})

test('dead devices are removed, other failures keep the device and do not stop the rest', async () => {
  answers = { phone: 410 }
  await handler({ Records: [record(false, true)] })
  assert.equal(sent.length, 1)
  assert.ok(!table.some((i) => i.SK === 'PUSH#phone'))

  answers = { laptop: 503 }
  await handler({ Records: [record(false, true)] })
  assert.ok(table.some((i) => i.SK === 'PUSH#laptop'))
})

test('the PEM key from Terraform works as VAPID key in a real push request', () => {
  const vapid = vapidKeys(pem)
  const browser = createECDH('prime256v1')
  const p256dh = browser.generateKeys().toString('base64url')
  const { headers } = webpush.generateRequestDetails(
    { endpoint: 'https://web.push.apple.com/x', keys: { p256dh, auth: Buffer.alloc(16, 1).toString('base64url') } },
    'hi',
    { vapidDetails: { subject: process.env.APP_URL!, ...vapid } },
  )
  assert.match(String(headers.Authorization), new RegExp(`^vapid t=.+, k=${vapid.publicKey}$`))
})
