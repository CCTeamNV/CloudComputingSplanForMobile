# loadtest

k6-Skripte und Dockerfile für den Lastgenerator auf ECS Fargate (ADR 0002). Infrastruktur im Terraform-Modul
`infra/modules/loadtest`, nur im Referenz-Account in `envs/dev` eingebunden: VPC mit zwei öffentlichen Subnetzen und
Internet Gateway (kein NAT), ECR, ECS-Cluster und Task-Definition (ARM64, 2 vCPU, 4 GiB). Im Idle läuft nichts; Kosten
entstehen nur für ECR-Speicher und für die Laufzeit der Tasks.

| Skript | Zweck |
|---|---|
| `smoke.js` | 5 VUs, 30 s gegen `GET /health`: prüft, dass Fargate, Netz und Logs funktionieren |

## Starten

```bash
aws login --profile splan && export AWS_PROFILE=splan
cd infra/envs/dev && terraform init -backend-config="bucket=splan-tfstate-048861330600" && cd -

scripts/loadtest.sh 3              # baut das Image, pusht nach ECR, startet 3 Tasks mit smoke.js
scripts/loadtest.sh 10 other.js    # anderes Skript aus loadtest/
aws logs tail /ecs/splan-dev-loadtest --follow --since 5m
```

Jeder Task bekommt `API_URL`, `FRONTEND_URL` und `TASKS` (Anzahl paralleler Tasks, um VUs aufzuteilen) als
Umgebungsvariablen. Die k6-Zusammenfassung jedes Tasks steht am Ende seines Log-Streams.
