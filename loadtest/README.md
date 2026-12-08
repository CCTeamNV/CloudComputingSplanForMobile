# loadtest

k6-Skripte und Dockerfile für den Lastgenerator auf ECS Fargate (ADR 0002). Infrastruktur im Terraform-Modul
`infra/modules/loadtest`, nur im Referenz-Account in `envs/dev` eingebunden: VPC mit zwei öffentlichen Subnetzen und
Internet Gateway (kein NAT), ECR, ECS-Cluster und Task-Definition (ARM64, 2 vCPU, 4 GiB). Im Idle läuft nichts; Kosten
entstehen nur für ECR-Speicher und für die Laufzeit der Tasks.

| Skript | Zweck |
|---|---|
| `smoke.js` | 5 VUs, 30 s gegen `GET /health`: prüft, dass Fargate, Netz und Logs funktionieren |
| `semesterstart.js` | Semesterstart 7:45 Uhr: Ramp-up auf `PEAK_VUS` (2.000) in 10 min, 2 min halten, Spike auf 5×; Mix 80 % Plan lesen, 15 % abonnieren, 5 % iCal |

`semesterstart.js` bildet den echten Ablauf ab (ADR 0013): pro VU einmal `GET /me/subscriptions` für die Signatur,
danach nur noch die Termin-Dateien von CloudFront. Alle Requests tragen `kind:api` oder `kind:catalog`; die Summary
zeigt beide getrennt (p50/p95/p99, req/s, Fehlerrate). Schwellen: p95 < 500 ms und Fehlerrate < 1 % je Pfad. Eine
Katalog-Antwort ohne JSON (CloudFront liefert bei fehlender Datei oder Signatur `index.html` mit 200) zählt als
Fehler (`invalid_catalog`).

Anmeldung: Die Testuser `k6-001` … `k6-<USERS>` aus dem Seed holen ihre Tokens im `setup()` über einen eigenen
Cognito-Client mit `USER_PASSWORD_AUTH`, den es nur in dev gibt (`loadtest_client_id`); der Web-Client und prod
bleiben bei SRP. Das Passwort kommt aus `SEED_PASSWORD` (Umgebung oder `.env`), nie aus dem Skript.

## Starten

```bash
aws login --profile splan && export AWS_PROFILE=splan
cd infra/envs/dev && terraform init -backend-config="bucket=splan-tfstate-048861330600" && cd -

scripts/loadtest.sh 3              # baut das Image, pusht nach ECR, startet 3 Tasks mit smoke.js
scripts/loadtest.sh 10 other.js    # anderes Skript aus loadtest/
PEAK_VUS=2000 USERS=10 scripts/loadtest.sh 4 semesterstart.js   # 4 Tasks, je 500 VUs
aws logs tail /ecs/splan-dev-loadtest --follow --since 5m
```

Lokal mit wenig Last (ohne Fargate, k6 im Container):

```bash
tf() { terraform -chdir=infra/envs/dev output -raw "$1"; }
docker run --rm --env-file .env -e API_URL="$(tf api_url)" -e FRONTEND_URL="$(tf frontend_url)" \
  -e COGNITO_CLIENT_ID="$(tf loadtest_client_id)" -e PEAK_VUS=10 -e SPIKE_FACTOR=2 -e RAMP=20s -e HOLD=20s \
  -v "$PWD/loadtest:/scripts:ro" grafana/k6:2.4.0 run /scripts/semesterstart.js
```

Jeder Task bekommt `API_URL`, `FRONTEND_URL`, `TASKS` (Anzahl paralleler Tasks, um VUs aufzuteilen),
`COGNITO_CLIENT_ID` und `SEED_PASSWORD` als Umgebungsvariablen, dazu `USERS`, `PEAK_VUS`, `RAMP`, `HOLD` und
`SPIKE_FACTOR`, falls in der Shell gesetzt. Die k6-Zusammenfassung jedes Tasks steht am Ende seines Log-Streams.
