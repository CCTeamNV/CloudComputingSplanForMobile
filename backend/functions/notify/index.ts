// Web push to everyone who subscribed to a course and opted in, when one of its sessions is cancelled (ADR 0014).
// Triggered by the table's DynamoDB Stream, filtered to sessions going from cancelled = false to true.
import { createPrivateKey } from 'node:crypto'
import { Logger } from '@aws-lambda-powertools/logger'
import { Tracer } from '@aws-lambda-powertools/tracer'
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { DeleteCommand } from '@aws-sdk/lib-dynamodb'
import type { DynamoDBRecord, DynamoDBStreamEvent } from 'aws-lambda'
import * as webpush from 'web-push'
import { db, pushItems, subscriberIds, tableName } from '../../shared/db.ts'
import { berlinDate, SESSION_PREFIX } from '../../shared/keys.ts'

const logger = new Logger({ serviceName: 'notify' })
// The push endpoint is a secret per device; captured HTTPS requests would put its path into X-Ray.
const tracer = new Tracer({ serviceName: 'notify', captureHTTPsRequests: false })
export const ssm = tracer.captureAWSv3Client(new SSMClient({}))
tracer.captureAWSv3Client(db)
/** Indirection for the tests. */
export const push = { send: webpush.sendNotification }

const PARALLEL = 25

const env = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

/** VAPID keys in web push format from the PEM private key (Terraform `tls_private_key`). */
export const vapidKeys = (pem: string): { publicKey: string; privateKey: string } => {
  const { d, x, y } = createPrivateKey(pem).export({ format: 'jwk' })
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')])
  return { publicKey: point.toString('base64url'), privateKey: d! }
}

let keyPair: Promise<{ publicKey: string; privateKey: string }> | undefined
/** Loaded once per container. */
const vapid = () =>
  (keyPair ??= ssm
    .send(new GetParameterCommand({ Name: env('PUSH_KEY_PARAM'), WithDecryption: true }))
    .then((r) => vapidKeys(r.Parameter!.Value!))
    .catch((err: unknown) => {
      keyPair = undefined // retry on the next event instead of caching the failure
      throw err
    }))

const when = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export type Cancellation = { courseId: string; start: Date; message: string }

/** The cancellation in a stream record, or undefined if there is nothing to tell (other change, or already over). */
export const cancellationOf = ({ dynamodb }: DynamoDBRecord, now: Date): Cancellation | undefined => {
  const { Keys, OldImage, NewImage } = dynamodb ?? {}
  // The event filter already checks this; repeated here, so a wrong filter never sends anything.
  if (!Keys?.SK?.S?.startsWith(SESSION_PREFIX) || OldImage?.cancelled?.BOOL !== false) return undefined
  if (NewImage?.cancelled?.BOOL !== true) return undefined
  const start = new Date(NewImage.start.S!)
  if (start <= now) return undefined
  return {
    courseId: Keys.PK.S!.slice('COURSE#'.length),
    start,
    message: JSON.stringify({
      title: `${NewImage.courseName.S} fällt aus`,
      body: `${when.format(start)} Uhr`,
      day: berlinDate(start),
      tag: Keys.SK.S, // a repeated message replaces the first one on the device
    }),
  }
}

const inChunks = async <T>(items: T[], work: (item: T) => Promise<void>): Promise<void> => {
  for (let i = 0; i < items.length; i += PARALLEL) await Promise.all(items.slice(i, i + PARALLEL).map(work))
}

export const handler = async (event: DynamoDBStreamEvent): Promise<void> => {
  const counts = { sent: 0, gone: 0, failed: 0 }
  for (const record of event.Records) {
    const now = new Date()
    const cancellation = cancellationOf(record, now)
    if (!cancellation) continue
    const options = {
      vapidDetails: { subject: env('APP_URL'), ...(await vapid()) },
      TTL: Math.ceil((cancellation.start.getTime() - now.getTime()) / 1000), // pointless once the session has started
      urgency: 'high' as const,
      timeout: 5000,
    }
    // shortcut: one invocation serves all devices, ~3000 in the 120 s timeout; beyond that fan out through SQS.
    await inChunks(await subscriberIds(cancellation.courseId), async (userId) => {
      for (const { key, subscription } of await pushItems(userId)) {
        try {
          await push.send(subscription, cancellation.message, options)
          counts.sent++
        } catch (err) {
          const { statusCode } = err as { statusCode?: number }
          if (statusCode === 404 || statusCode === 410) {
            await db.send(new DeleteCommand({ TableName: tableName(), Key: key }))
            counts.gone++
          } else {
            // Best effort: failing the batch would send everyone else the message again.
            counts.failed++
            logger.warn('push failed', { statusCode }) // never the error itself, it contains the endpoint
          }
        }
      }
    })
  }
  logger.info('notified', counts)
}
