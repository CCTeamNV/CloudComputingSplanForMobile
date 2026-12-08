// Smoke test for the Fargate setup (#28): a few VUs against the public health route.
import { check } from 'k6'
import http from 'k6/http'

export const options = {
  vus: 5,
  duration: '30s',
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<1000'] },
}

export default function () {
  check(http.get(`${__ENV.API_URL}/health`), { 'status 200': (r) => r.status === 200 })
}
