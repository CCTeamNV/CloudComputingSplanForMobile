#!/usr/bin/env python3
"""Cost model for the Pricing section (#31). Prints the Markdown tables of the README: python3 scripts/pricing.py

Prices: AWS Price List API, eu-central-1, list prices in USD, fetched 08.12.2026.
Measurements: load test #30 and files in dev (README, Scalability & Load Testing).
Each flow (plan, subscriptions, iCal) yields usage quantities; only the sum is priced, with or without free tier.
"""
from collections import Counter

# --- Prices (USD) ---
API_REQ = 1.20e-6  # API Gateway HTTP API, first 300 M requests/month (1.08e-6 beyond, ignored: < 10 % effect)
LAMBDA_REQ, LAMBDA_GBS = 0.20e-6, 13.3334e-6  # ARM
DDB_RRU, DDB_WRU = 0.1525e-6, 0.7625e-6  # on-demand
CF_REQ = 1.20e-6  # CloudFront HTTPS request, Europe
CF_GB = [(10_240, 0.085), (51_200, 0.080), (153_600, 0.060), (float('inf'), 0.040)]  # cumulative GB tiers
DT_GB = [(10_240, 0.090), (51_200, 0.085), (153_600, 0.070), (float('inf'), 0.050)]  # internet out of the region
COGNITO_ESSENTIALS = 0.015  # per MAU
COGNITO_LITE = [(90_000, 0.0055), (990_000, 0.0046), (9_990_000, 0.00325), (float('inf'), 0.0025)]  # MAU after free
LOGS_GB = 0.63  # CloudWatch Logs ingestion
XRAY_TRACE = 5.0e-6
FARGATE_VCPU_H, FARGATE_GB_H, ALB_H, ALB_LCU_H = 0.03725, 0.00409, 0.027, 0.008

# Always-free tier per account and month; 12-month offers (e.g. API Gateway) left out on purpose.
FREE = Counter(lambda_req=1e6, lambda_gbs=400_000, cf_req=10e6, cf_gb=1024, dt_gb=100, mau=10_000, logs_gb=5,
               traces=100_000)

# --- Measurements ---
MEM_GB = 0.25  # Lambda 256 MB
MS_STUDENT, MS_ICAL = 43.5, 150.0  # average duration, load test run 2 (warm)
LOG_BYTES = 900  # per API request: ~650 B Lambda log + ~250 B API access log
FILE_KB, FILE_GZ_KB = 7.9, 0.8  # session file of one course; CloudFront compresses (compress = true)
ICAL_KB, ICAL_GZ_KB = 3.8, 0.41  # iCal feed per course (15.3 KB for 4 courses); API Gateway does not compress
SUBS_KB = 2.0  # response of GET /me/subscriptions

# --- Assumptions per active user and month (semester) ---
COURSES = 6  # subscribed courses
OPENS = 60  # app opens: 3 per lecture day, 20 lecture days
SUB_CHANGES = 4  # subscribe/unsubscribe
ICAL_SHARE = 0.3  # users with a calendar subscription
ICAL_INTERVAL_MIN = 60  # poll interval of the calendar apps (Google: hours, Apple: 5-60 min)
ACTIVE_HOURS = 12  # per day with traffic (X-Ray reservoir of 1 trace/s applies only then)
BUNDLES = 1.5  # option: one file per program/semester; files a student needs (some courses from another semester)
BUNDLE_COURSES = 8  # courses in one program/semester file

SCENARIOS = [('1 Hochschule (HHN)', 8_000), ('10 Hochschulen', 100_000), ('Alle deutschen Hochschulen', 2_900_000)]


def tiered(amount, tiers):
    cost, lower = 0.0, 0.0
    for upper, price in tiers:
        cost += max(0.0, min(amount, upper) - lower) * price
        lower = upper
    return cost


def call(n, ms, rru, wru=0.0, dt_kb=0.0):
    """n API requests to a Lambda with ms duration, DynamoDB units and response size per request."""
    return Counter(api=n, lambda_req=n, lambda_gbs=n * ms / 1000 * MEM_GB, rru=n * rru, wru=n * wru,
                   dt_gb=n * dt_kb / 1e6)


def plan(users, mode='static'):
    opens = users * OPENS
    if mode == 'static':  # today: GET /me/subscriptions (signature) + one CloudFront file per course
        return call(opens, MS_STUDENT, 0.5 + COURSES * 0.5, dt_kb=SUBS_KB) + Counter(
            cf_req=opens * COURSES, cf_gb=opens * COURSES * FILE_GZ_KB / 1e6)
    if mode == 'bundle':  # option: one file per program/semester instead of one per course
        return call(opens, MS_STUDENT, 0.5 + COURSES * 0.5, dt_kb=SUBS_KB) + Counter(
            cf_req=opens * BUNDLES, cf_gb=opens * BUNDLES * BUNDLE_COURSES * FILE_GZ_KB / 1e6)
    # before ADR 0013: GET /me/schedule, same reads as the iCal feed, JSON from API Gateway uncompressed
    return call(opens, MS_ICAL, 0.5 + COURSES * 1.0, dt_kb=COURSES * FILE_KB)


def subscriptions(users):
    return call(users * SUB_CHANGES, MS_STUDENT, 1.0, wru=1.0)


def ical(users, mode='lambda', interval=ICAL_INTERVAL_MIN, ttl=60):
    polls = users * ICAL_SHARE * 30 * 24 * 60 / interval
    reads = 0.5 + 0.5 + COURSES * 1.0  # token, subscriptions, sessions per course
    if mode in ('lambda', 'lambda+gzip'):  # gzip: the Lambda compresses the feed (Content-Encoding), no CloudFront
        return call(polls, MS_ICAL, reads, dt_kb=COURSES * (ICAL_GZ_KB if mode == 'lambda+gzip' else ICAL_KB))
    hit = max(0.0, 1 - interval / ttl)  # a poll hits only if the previous one is younger than the TTL
    kb = COURSES * (ICAL_GZ_KB if mode == 'cache+gzip' else ICAL_KB)
    return call(polls * (1 - hit), MS_ICAL, reads) + Counter(cf_req=polls, cf_gb=polls * kb / 1e6)


def price(q, users=0, free=True):
    f = FREE if free else Counter()
    traces = min(q['api'], ACTIVE_HOURS * 3600 * 30) + 0.05 * max(0, q['api'] - ACTIVE_HOURS * 3600 * 30)
    c = {
        'API Gateway': q['api'] * API_REQ,
        'Lambda': max(0, q['lambda_req'] - f['lambda_req']) * LAMBDA_REQ
        + max(0, q['lambda_gbs'] - f['lambda_gbs']) * LAMBDA_GBS,
        'DynamoDB': q['rru'] * DDB_RRU + q['wru'] * DDB_WRU,
        'CloudFront': max(0, q['cf_req'] - f['cf_req']) * CF_REQ + tiered(max(0, q['cf_gb'] - f['cf_gb']), CF_GB),
        'Datentransfer ab API': tiered(max(0, q['dt_gb'] - f['dt_gb']), DT_GB),
        'Cognito (Essentials)': max(0, users - f['mau']) * COGNITO_ESSENTIALS,
        'CloudWatch Logs': max(0, q['api'] * LOG_BYTES / 1e9 - f['logs_gb']) * LOGS_GB,
        'X-Ray': max(0, traces - f['traces']) * XRAY_TRACE,
    }
    return c


def usd(x):
    return f'{x:,.2f} $'.replace(',', '_').replace('.', ',').replace('_', '.')


def ct(x):
    return f'{100 * x:.2f} ct'.replace('.', ',')


def num(x):
    return f'{x:,.0f}'.replace(',', '.')


def total(users):
    return plan(users) + subscriptions(users) + ical(users, 'lambda+gzip')  # gzip since #78


# Self-check: tiers, free tier and the cache hit model behave.
assert tiered(15_000, CF_GB) == 10_240 * 0.085 + 4_760 * 0.080
assert price(Counter(), 20_000)['Cognito (Essentials)'] == 10_000 * COGNITO_ESSENTIALS
assert ical(1000, 'cache', interval=15)['api'] == ical(1000, interval=15)['api'] * 0.25

if __name__ == '__main__':
    print('### Kosten je Szenario (Semestermonat, mit dauerhaftem Free Tier)\n')
    print('| Szenario | Nutzer (MAU) | API-Requests | Kosten/Monat | ohne Cognito | Kosten/User/Monat |')
    print('|---|---|---|---|---|---|')
    for name, users in SCENARIOS:
        q = total(users)
        c = price(q, users)
        t = sum(c.values())
        print(f'| {name} | {num(users)} | {num(q["api"])} | {usd(t)} | {usd(t - c["Cognito (Essentials)"])} '
              f'| {ct(t / users)} |')

    print('\n### Aufschlüsselung nach Dienst (Kosten/Monat, mit Free Tier)\n')
    rows = [price(total(u), u) for _, u in SCENARIOS]
    print('| Dienst | ' + ' | '.join(n for n, _ in SCENARIOS) + ' |')
    print('|---|' + '---|' * len(SCENARIOS))
    for k in rows[0]:
        print(f'| {k} | ' + ' | '.join(usd(r[k]) for r in rows) + ' |')

    print('\n### Cognito: Essentials (heute) vs. Lite (nach 10.000 freien MAU)\n')
    print('| Szenario | Essentials | Lite | Ersparnis |')
    print('|---|---|---|---|')
    for name, users in SCENARIOS:
        e = max(0, users - FREE['mau']) * COGNITO_ESSENTIALS
        lite = tiered(max(0, users - FREE['mau']), COGNITO_LITE)
        print(f'| {name} | {usd(e)} | {usd(lite)} | {usd(e - lite)} ({100 * (e - lite) / e:.0f} %) |' if e else
              f'| {name} | {usd(0)} | {usd(0)} | – |')

    print('\n### Planabruf: statische Dateien (heute) vs. Lambda (`GET /me/schedule`)\n')
    print('Nur der Planabruf (alle App-Öffnungen eines Monats). Listenpreis ohne Free Tier und, weil der Free Tier pro '
          'Account gilt, zusätzlich mit Free Tier, wenn der Planabruf ihn allein nutzt.\n')
    print('| Szenario | statisch je Kurs (heute) | Lambda (vorher) | statisch gebündelt (Option) '
          '| mit Free Tier: heute / Lambda / gebündelt |')
    print('|---|---|---|---|---|')
    for name, users in SCENARIOS:
        s, l, b = (sum(price(plan(users, m), free=False).values()) for m in ('static', 'lambda', 'bundle'))
        sf, lf, bf = (sum(price(plan(users, m)).values()) for m in ('static', 'lambda', 'bundle'))
        print(f'| {name} | {usd(s)} ({100 * (s - l) / l:+.0f} %) | {usd(l)} | {usd(b)} ({100 * (b - l) / l:+.0f} %) '
              f'| {usd(sf)} / {usd(lf)} / {usd(bf)} |')

    print('\n### iCal: Lambda (heute) vs. CloudFront-Cache (TTL 60 min)\n')
    print(f'Nur die iCal-Abrufe, {100 * ICAL_SHARE:.0f} % der Nutzer mit Abo, Listenpreis ohne Free Tier. 10 Hochschulen, je Abruf-Intervall:\n')
    print('| Abruf-Intervall | Abrufe/Monat | Lambda ohne gzip (bis #78) | Lambda + gzip (heute) | Cache | Cache + gzip |')
    print('|---|---|---|---|---|---|')
    users = 100_000
    for interval in (15, 60, 480):
        lam, lgz, cache, cgz = (sum(price(ical(users, m, interval), free=False).values())
                                for m in ('lambda', 'lambda+gzip', 'cache', 'cache+gzip'))
        pct = lambda x: f'{usd(x)} ({100 * (x - lam) / lam:+.0f} %)'
        print(f'| {interval} min | {num(ical(users, "lambda", interval)["api"])} | {usd(lam)} | {pct(lgz)} '
              f'| {pct(cache)} | {pct(cgz)} |')

    print('\nJe Szenario, beide Wege mit gzip; in Klammern der Unterschied des Caches zu heute:\n')
    print('| Szenario | alle 15 min: heute / Cache | alle 60 min: heute / Cache |')
    print('|---|---|---|')
    for name, users in SCENARIOS:
        cells = []
        for interval in (15, 60):
            lgz, cgz = (sum(price(ical(users, m, interval), free=False).values()) for m in ('lambda+gzip', 'cache+gzip'))
            cells.append(f'{usd(lgz)} / {usd(cgz)} ({100 * (cgz - lgz) / lgz:+.0f} %)')
        print(f'| {name} | ' + ' | '.join(cells) + ' |')

    print('\n### Schwelle: ab wann Container günstiger wären\n')
    base = 730 * (2 * (0.25 * FARGATE_VCPU_H + 0.5 * FARGATE_GB_H) + ALB_H + ALB_LCU_H)
    per_req = API_REQ + LAMBDA_REQ + MS_STUDENT / 1000 * MEM_GB * LAMBDA_GBS
    print(f'Mindestbetrieb mit Containern (2 Fargate-Tasks à 0,25 vCPU/0,5 GB, 1 Application Load Balancer mit 1 Kapazitätseinheit, rund um die Uhr): '
          f'{usd(base)}/Monat. API Gateway + Lambda kosten {usd(per_req * 1e6)} je Mio. Requests. Gleichstand bei rund '
          f'{num(base / per_req)} API-Requests/Monat (≈ {base / per_req / 2_592_000:.0f} req/s im Mittel).')
