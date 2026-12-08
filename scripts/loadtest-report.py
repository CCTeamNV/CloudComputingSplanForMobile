#!/usr/bin/env python3
"""Summary of one load test run (#30): k6 results of all tasks plus CloudWatch metrics of the same window.

Usage: AWS_PROFILE=splan scripts/loadtest-report.py <start> <end>      (ISO times in UTC, e.g. 2026-12-08T19:44:25Z)
Needs `terraform init` in infra/envs/dev. Prints Markdown for the README.
"""
import json
import re
import subprocess
import sys
from datetime import datetime

start, end = sys.argv[1], sys.argv[2]
ROOT = subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.strip()


def aws(*args):
    out = subprocess.run(['aws', *args, '--output', 'json'], capture_output=True, text=True, check=True).stdout
    return json.loads(out) if out.strip() else None


def tf(name):
    return subprocess.run(['terraform', f'-chdir={ROOT}/infra/envs/dev', 'output', '-raw', name],
                          capture_output=True, text=True, check=True).stdout


# --- k6: one end-of-test summary per task in the log group ---
ms = lambda t: int(datetime.fromisoformat(t.replace('Z', '+00:00')).timestamp() * 1000)
lines, token = [], None
while True:
    page = aws('logs', 'filter-log-events', '--log-group-name', '/ecs/splan-dev-loadtest',
               '--start-time', str(ms(start)), '--end-time', str(ms(end) + 300_000),
               *(['--next-token', token] if token else []))
    lines += [(e['logStreamName'], e['message']) for e in page['events']]
    token = page.get('nextToken')
    if not token:
        break

def to_ms(v):  # k6 prints 812µs, 15.35ms or 1.5s
    n = float(re.sub(r'[^\d.]', '', v))
    return n / 1000 if v.endswith('µs') else n * 1000 if v.endswith('s') and not v.endswith('ms') else n


tasks = {}
for stream, msg in lines:
    t = tasks.setdefault(stream, {})
    if m := re.search(r'\{ kind:(api|catalog) \}\.+: avg=\S+\s+p\(50\)=(\S+)\s+p\(95\)=(\S+)\s+p\(99\)=(\S+)', msg):
        t[f'{m[1]}_lat'] = tuple(to_ms(v) for v in (m[2], m[3], m[4]))
    elif m := re.search(r'\{ kind:(api|catalog) \}\.+: ([\d.]+)%\s+(\d+) out of (\d+)', msg):
        t[f'{m[1]}_failed'] = (int(m[3]), int(m[4]))
    elif m := re.search(r'\{ kind:(api|catalog) \}\.+: (\d+)\s+([\d.]+)/s', msg):
        t[f'{m[1]}_reqs'] = (int(m[2]), float(m[3]))
    elif m := re.search(r'^\s*(invalid_catalog|catalog_cache_hit)\.+: ([\d.]+)%', msg):
        t[m[1]] = float(m[2])
    elif m := re.search(r'^\s*vus_max\.+: (\d+)', msg):
        t['vus_max'] = int(m[1])
tasks = {k: v for k, v in tasks.items() if 'api_reqs' in v}

print(f'### k6 ({len(tasks)} Tasks, {start} bis {end})\n')
print('| Pfad | Requests | req/s (Summe) | Fehler | p50 / p95 / p99 je Task (Spanne) |')
print('|---|---|---|---|---|')
for kind in ('api', 'catalog'):
    reqs = sum(t[f'{kind}_reqs'][0] for t in tasks.values())
    rps = sum(t[f'{kind}_reqs'][1] for t in tasks.values())
    failed = sum(t.get(f'{kind}_failed', (0, 0))[0] for t in tasks.values())
    lat = [t[f'{kind}_lat'] for t in tasks.values() if f'{kind}_lat' in t]
    span = ' / '.join(f'{min(x[i] for x in lat):.0f}–{max(x[i] for x in lat):.0f} ms' for i in range(3)) if lat else '-'
    print(f'| {kind} | {reqs:,} | {rps:,.1f} | {failed:,} ({100 * failed / max(reqs, 1):.2f} %) | {span} |')
vus = sum(t.get('vus_max', 0) for t in tasks.values())
hits = [t['catalog_cache_hit'] for t in tasks.values() if 'catalog_cache_hit' in t]
print(f'\nVUs (Summe der Maxima): {vus:,}. Katalog ohne JSON: '
      f'{max((t.get("invalid_catalog", 0) for t in tasks.values()), default=0):.2f} % (max je Task).'
      + (f' Cache-Hit-Rate Katalog: {sum(hits) / len(hits):.1f} % (Mittel der Tasks).' if hits else ''))

# --- CloudWatch: what the backend saw ---
api_id = re.sub(r'https://([^.]+)\..*', r'\1', tf('api_url'))
table = tf('table_name')
fns = ['student', 'ical']


def stat(ns, metric, dims, statistic, period=60):
    q = {'Id': 'm', 'MetricStat': {'Metric': {'Namespace': ns, 'MetricName': metric,
         'Dimensions': [{'Name': k, 'Value': v} for k, v in dims.items()]}, 'Period': period, 'Stat': statistic}}
    r = aws('cloudwatch', 'get-metric-data', '--start-time', start, '--end-time', end,
            '--metric-data-queries', json.dumps([q]))
    return r['MetricDataResults'][0]['Values']


api = {'ApiId': api_id}
total = lambda vals: sum(vals)
peak = lambda vals: max(vals, default=0)
print('\n### Backend (CloudWatch)\n')
print('| Kennzahl | Wert |')
print('|---|---|')
print(f'| API-Requests gesamt | {total(stat("AWS/ApiGateway", "Count", api, "Sum")):,.0f} |')
print(f'| API-Requests/s (Spitze, Minutenmittel) | {peak(stat("AWS/ApiGateway", "Count", api, "Sum")) / 60:,.1f} |')
print(f'| API 4xx (v. a. 429 Throttling) | {total(stat("AWS/ApiGateway", "4xx", api, "Sum")):,.0f} |')
print(f'| API 5xx | {total(stat("AWS/ApiGateway", "5xx", api, "Sum")):,.0f} |')
print(f'| API-Latenz p95 (schlechteste Minute) | {peak(stat("AWS/ApiGateway", "Latency", api, "p95")):,.0f} ms |')
for fn in fns:
    d = {'FunctionName': f'splan-dev-{fn}'}
    print(f'| λ {fn}: Aufrufe / max. gleichzeitig / Throttles / Errors | '
          f'{total(stat("AWS/Lambda", "Invocations", d, "Sum")):,.0f} / '
          f'{peak(stat("AWS/Lambda", "ConcurrentExecutions", d, "Maximum")):,.0f} / '
          f'{total(stat("AWS/Lambda", "Throttles", d, "Sum")):,.0f} / {total(stat("AWS/Lambda", "Errors", d, "Sum")):,.0f} |')
    print(f'| λ {fn}: Dauer p95 (schlechteste Minute) | {peak(stat("AWS/Lambda", "Duration", d, "p95")):,.0f} ms |')
tbl = {'TableName': table}
print(f'| DynamoDB: verbrauchte RCU / WCU gesamt | {total(stat("AWS/DynamoDB", "ConsumedReadCapacityUnits", tbl, "Sum")):,.0f} / '
      f'{total(stat("AWS/DynamoDB", "ConsumedWriteCapacityUnits", tbl, "Sum")):,.0f} |')
print(f'| DynamoDB: Throttle-Events (Read/Write) | {total(stat("AWS/DynamoDB", "ReadThrottleEvents", tbl, "Sum")):,.0f} / '
      f'{total(stat("AWS/DynamoDB", "WriteThrottleEvents", tbl, "Sum")):,.0f} |')
