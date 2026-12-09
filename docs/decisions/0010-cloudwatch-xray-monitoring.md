# 0010: Monitoring mit CloudWatch, X-Ray und SNS-Alarmen

- Status: akzeptiert
- Datum: 2026-10-23

## Kontext

Wir müssen Gesundheit und Verhalten verteilter Komponenten beobachten und Probleme erkennen können,
ohne zusätzliche Kosten oder externe API-Keys.

## Optionen

1. CloudWatch Logs/Metriken/Dashboard + X-Ray + SNS
2. Grafana Cloud oder Datadog: schönere Dashboards, externer Dienst und Secret
3. CloudWatch ohne Tracing

## Entscheidung

Option 1, komplett in Terraform (Modul `monitoring`): strukturierte JSON-Logs mit Powertools, X-Ray-Tracing,
ein Dashboard pro Umgebung, vier Alarme je Umgebung (API-5xx-Rate, API-p95-Latenz, Fehler des Catalog-Publishers,
`IteratorAge` des Streams) an das SNS-Topic `splan-alerts` mit E-Mail-Subscription. Das Topic liegt in
`infra/bootstrap`, damit die Subscription `destroy`/`apply` der Umgebungen übersteht. Budget-Warnungen kommen aus
AWS Budgets, nicht aus CloudWatch.

## Konsequenzen

- Im Free Tier: 10 Alarm-Metriken pro Account für dev und prod zusammen, deshalb 4 Alarme (5 Metriken) je Umgebung;
  Lambda-Errors/Throttles der API-Lambdas zeigen sich als 5xx und stehen im Dashboard. 2 von 3 Dashboards.
- X-Ray: Lambda sampelt fest 1 Request pro Sekunde plus 5 %, die Rate ist nicht einstellbar. Bei einer Hochschule
  der größte Kostenposten (~6 $/Monat, README Pricing); wir behalten es für die Fehlersuche in prod.
- E-Mail-Subscription muss einmal bestätigt werden; `apply` wird dadurch nicht blockiert.
