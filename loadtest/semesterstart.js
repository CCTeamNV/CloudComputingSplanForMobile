// Scenario "Semesterstart 7:45" plus spike (#29). Mix per iteration: 80 % read the plan, 15 % subscribe, 5 % iCal.
// Reading the plan follows the app (ADR 0013): once per VU GET /me/subscriptions (signature), then only the static
// session files from CloudFront. Requests carry the tag kind=api or kind=catalog, so both paths are evaluated apart.
//
// Env: API_URL, FRONTEND_URL, COGNITO_CLIENT_ID, SEED_PASSWORD (never in the script), optional AWS_REGION,
// USERS (seeded k6-NNN users, default 10), PEAK_VUS (whole test, default 2000), TASKS (Fargate tasks sharing the
// load, default 1), TASK_INDEX (0 … TASKS-1, set per task by scripts/loadtest.sh), RAMP/HOLD (default 10m/2m),
// SPIKE_FACTOR (default 5).
import { check, fail, sleep } from 'k6'
import http from 'k6/http'
import { Rate } from 'k6/metrics'

const env = (name, fallback) => __ENV[name] ?? fallback ?? fail(`env ${name} is missing`)
const API = env('API_URL')
const WEB = env('FRONTEND_URL')
const USERS = Number(env('USERS', '10'))
const TASKS = Number(env('TASKS', '1'))
const TASK_INDEX = Number(env('TASK_INDEX', '0'))
const PEAK = Math.max(1, Math.ceil(Number(env('PEAK_VUS', '2000')) / TASKS))
const SPIKE = Math.ceil(PEAK * Number(env('SPIKE_FACTOR', '5')))
const RAMP = env('RAMP', '10m')
const HOLD = env('HOLD', '2m')

// CloudFront answers a missing file or a bad signature with index.html and 200: that must count as an error.
const invalidCatalog = new Rate('invalid_catalog')
// Share of catalog files CloudFront served from its cache (X-Cache header); free, unlike CloudFront's own metric.
const catalogCacheHit = new Rate('catalog_cache_hit')

export const options = {
  setupTimeout: '5m',
  scenarios: {
    semesterstart: {
      executor: 'ramping-vus',
      stages: [
        { duration: RAMP, target: PEAK },
        { duration: HOLD, target: PEAK },
        { duration: '30s', target: SPIKE }, // spike: everyone opens the plan at once
        { duration: HOLD, target: SPIKE },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '30s',
    },
  },
  thresholds: {
    'http_req_duration{kind:api}': ['p(95)<500'],
    'http_req_duration{kind:catalog}': ['p(95)<500'],
    'http_req_failed{kind:api}': ['rate<0.01'],
    'http_req_failed{kind:catalog}': ['rate<0.01'],
    'http_reqs{kind:api}': ['count>0'], // listed per tag in the summary, for req/s
    'http_reqs{kind:catalog}': ['count>0'],
    invalid_catalog: ['rate<0.01'],
    catalog_cache_hit: ['rate>=0'], // always passes; listed in the summary
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
}

// Fixed `name` tags: k6 would otherwise use the full URL (signature, tokens, one time series per course).
const auth = (token, name) => ({ headers: { authorization: `Bearer ${token}` }, tags: { kind: 'api', name } })

function catalog(path, query) {
  const name = `GET /catalog/${path.split('/')[0]}/…`
  const res = http.get(`${WEB}/catalog/${path}?${query}`, { tags: { kind: 'catalog', name } })
  const ok = res.status === 200 && String(res.headers['Content-Type']).includes('application/json')
  invalidCatalog.add(!ok)
  if (ok) catalogCacheHit.add(String(res.headers['X-Cache']).startsWith('Hit'))
  check(res, { 'catalog json': () => ok })
  return ok ? res.json('items') : []
}

// Tokens once per task (Cognito auth quotas). Each task takes its own share of k6-001 … k6-USERS: setup() rotates the
// users' iCal links, so two tasks with the same user would invalidate each other's link.
export function setup() {
  const password = env('SEED_PASSWORD')
  const users = []
  for (let i = 1 + TASK_INDEX; i <= USERS; i += TASKS) {
    const res = http.post(
      `https://cognito-idp.${env('AWS_REGION', 'eu-central-1')}.amazonaws.com/`,
      JSON.stringify({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: env('COGNITO_CLIENT_ID'),
        AuthParameters: { USERNAME: `k6-${String(i).padStart(3, '0')}@loadtest.example.com`, PASSWORD: password },
      }),
      {
        headers: {
          'content-type': 'application/x-amz-json-1.1',
          'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth',
        },
        tags: { kind: 'setup', name: 'cognito InitiateAuth' },
      },
    )
    if (res.status !== 200) fail(`login k6-${i} failed: HTTP ${res.status}`)
    const token = res.json('AuthenticationResult.AccessToken')
    // iCal link per user; rotating it is fine for test users.
    const ical = http.post(`${API}/me/ical-token`, null, {
      ...auth(token),
      tags: { kind: 'setup', name: 'POST /me/ical-token' },
    })
    users.push({ token, ical: ical.status === 201 ? ical.json('url') : null })
  }
  if (!users.length) fail(`no test users for task ${TASK_INDEX}: USERS (${USERS}) must be >= TASKS (${TASKS})`)
  // Courses the test users do not have (SEB, 1st semester): toggled by the subscribe share of the mix.
  const subs = http.get(`${API}/me/subscriptions`, {
    ...auth(users[0].token),
    tags: { kind: 'setup', name: 'GET /me/subscriptions' },
  })
  const query = subs.json('catalogAccess.query')
  const extra = catalog('courses/seb/1.json', query).map((c) => c.id)
  if (!extra.length) fail('no courses in catalog/courses/seb/1.json')
  return { users, extra }
}

// Per VU (one "app session"): subscriptions and signature, fetched on the first plan view and when it expires.
let session = null

function readPlan(user) {
  if (!session || Date.parse(session.expiresAt) - 60_000 < Date.now()) {
    const res = http.get(`${API}/me/subscriptions`, auth(user.token, 'GET /me/subscriptions'))
    if (!check(res, { 'subscriptions 200': (r) => r.status === 200 })) return
    session = { courses: res.json('items').map((c) => c.id), ...res.json('catalogAccess') }
  }
  for (const id of session.courses) catalog(`sessions/${id}.json`, session.query)
}

function subscribe(user, courseId) {
  const url = `${API}/me/subscriptions/${courseId}`
  check(http.put(url, null, auth(user.token, 'PUT /me/subscriptions/{id}')), {
    'subscribe 204': (r) => r.status === 204,
  })
  sleep(1)
  check(http.del(url, null, auth(user.token, 'DELETE /me/subscriptions/{id}')), {
    'unsubscribe 204': (r) => r.status === 204,
  })
}

export default function ({ users, extra }) {
  const user = users[(__VU - 1) % users.length]
  const r = Math.random()
  if (r < 0.8) readPlan(user)
  else if (r < 0.95) subscribe(user, extra[__ITER % extra.length])
  else if (user.ical) {
    check(http.get(user.ical, { tags: { kind: 'api', name: 'GET /ical/{token}' } }), {
      'ical 200': (r) => r.status === 200,
    })
  }
  sleep(2 + Math.random() * 6) // look at the plan, then put the phone away
}
