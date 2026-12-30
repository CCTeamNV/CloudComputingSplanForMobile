# SPLAN for Mobile

Stundenplan-App für die Hochschule Heilbronn (HHN), ähnlich SPLAN, aber mobile-first: persönlicher Stundenplan,
sichtbare Ausfälle und Raumänderungen, Kalender-Abo im iCalendar-Format (iCal). Semesterprojekt Cloud Computing, Abgabe 18.01.2027.

- Aufgabenstellung: [`docs/assignment.md`](docs/assignment.md)
- Architekturentscheidungen, Architecture Decision Records (ADR): [`docs/decisions/`](docs/decisions/)
- Roadmap: [`docs/roadmap.md`](docs/roadmap.md)

## Setup

Bringt die ganze App mit einem Befehl in einen eigenen Account bei Amazon Web Services (AWS, Region `eu-central-1`).

**Voraussetzungen:** Node.js ≥ 22, Terraform ≥ 1.10, AWS Command Line Interface (CLI) v2, curl
und eine Bash (macOS, Linux, unter Windows das Windows Subsystem for Linux).
Der angemeldete AWS-User braucht Admin-Rechte, weil Terraform Rollen im Identity and
Access Management (IAM) anlegt.

```bash
git clone https://github.com/CCTeamNV/CloudComputingSplanForMobile.git && cd CloudComputingSplanForMobile
aws login          # oder ein anderes Profil: export AWS_PROFILE=<name>
scripts/deploy.sh  # Umgebung dev; für prod: scripts/deploy.sh prod
```

Das Skript fragt nach einem Passwort für die Demo-User und beim ersten Mal nach einer E-Mail-Adresse für Kosten- und
Fehlermeldungen. Terraform zeigt vor jeder Änderung den Plan und wartet auf `yes`. Danach steht die Adresse der App im
Terminal. Der Befehl lässt sich gefahrlos wiederholen, etwa für ein Update oder nach einem Abbruch.

| Schritt | Was passiert |
|---|---|
| Bootstrap (nur beim ersten Mal) | State-Bucket, Budget-Alarm, Topic im Simple Notification Service (SNS); **keine** Rollen für Continuous Integration (CI), unser GitHub-Repo bekommt also keinen Zugriff auf den Account |
| Infrastruktur | `terraform apply` in `infra/envs/<env>` |
| Frontend | Build und Upload in einen Bucket im Simple Storage Service (S3) |
| Demo-Daten | Kurse, Termine und User per Seed-Skript |

**Anmelden** mit dem Demo-Passwort: `admin@loadtest.example.com` (Admin), `dozent.beispiel@loadtest.example.com`
(Dozent), `k6-001@loadtest.example.com` (Student). Selbst registrieren geht mit einer Adresse der Hochschule Heilbronn;
andere Domains trägt man in `infra/envs/<env>/main.tf` unter `allowed_email_domains` ein.

**Abbauen:** `terraform -chdir=infra/envs/dev destroy`, danach `terraform -chdir=infra/bootstrap destroy` (fragt nach
der E-Mail-Adresse, der Wert ist dabei egal). prod hat einen Löschschutz, siehe
[`infra/envs/prod/README.md`](infra/envs/prod/README.md).

## Architecture

### Problemdefinition

| Problem mit SPLAN | Unsere Lösung |
|---|---|
| Tabellenansicht auf dem Smartphone kaum nutzbar | Mobile-first Tages- und Wochenansicht als Progressive Web App (PWA) |
| Studiengang/Semester muss jedes Mal neu gefiltert werden | Kurse einmal abonnieren → persönlicher Plan nach Login |
| Ausfälle und Raumänderungen fallen nicht auf | Markierung direkt im Plan; Dozierende pflegen ihre Termine selbst |

**Zielgruppen und Rollen:** Studierende (Plan lesen, Kurse abonnieren), Dozierende (eigene Termine absagen,
Raum ändern), Admins (Kurse, Termine, Räume, Rollen pflegen).

**Minimum Viable Product (MVP):** alles oben, dazu ein persönlicher iCal-Abo-Link für Google/Apple/Outlook (ein Kalender-Abo bietet auch SPLAN).
**Nice-to-have:** Push-/E-Mail-Benachrichtigungen, Offline-Cache.

### Cloud-Provider

AWS in `eu-central-1` (Frankfurt), siehe [ADR 0001](docs/decisions/0001-aws-eu-central-1.md): Daten bleiben in der Europäischen Union,
breitestes Serverless-Angebot mit echtem Scale-to-Zero (Lambda, DynamoDB on-demand, Cognito), großzügiges Free Tier.
Zwei Free-Plan-Accounts (je Teammitglied einer), jeder betreibt eine eigene dev- und prod-Instanz
([ADR 0012](docs/decisions/0012-two-accounts-human-access.md)).

### Übersicht

λ steht für eine Lambda-Funktion. Abkürzungen im Bild: Application Programming Interface (API), JSON Web Token (JWT),
Origin Access Control (OAC), Systems Manager (SSM), Elastic Container Service (ECS), Elastic Container Registry (ECR).

```mermaid
flowchart LR
    U["Studierende / Dozierende / Admins<br/>Smartphone und Desktop"]
    CAL["Kalender-Apps"]

    subgraph Edge
        CF["CloudFront"]
        S3F[("S3 Frontend-Bucket<br/>privat, OAC")]
    end

    subgraph Auth
        COG["Cognito User Pool<br/>Gruppen: lecturer, admin"]
        PRE["λ pre-signup<br/>nur Hochschul-Mail"]
    end

    subgraph API
        APIGW["API Gateway HTTP API<br/>JWT-Authorizer, Throttling"]
        LS["λ student"]
        LL["λ lecturer"]
        LA["λ admin"]
        LI["λ ical"]
        LH["λ health"]
    end

    DDB[("DynamoDB<br/>on-demand, Single Table")]
    LC["λ catalog<br/>schreibt JSON-Dateien"]
    LN["λ notify<br/>Ausfall melden"]
    PUSH["Push-Dienste<br/>Google, Apple, Mozilla"]
    SSM["SSM Parameter Store<br/>Signaturschlüssel"]

    subgraph Observability
        CW["CloudWatch<br/>Logs, Metriken, Dashboard"]
        XR["X-Ray"]
        SNS["SNS → E-Mail"]
    end

    subgraph Lasttest["Lasttest (nur bei Bedarf)"]
        ECS["ECS Fargate<br/>k6-Tasks"]
        ECR[("ECR")]
    end

    U -- "App und /catalog (signierte URL)" --> CF --> S3F
    U -- "Sign-up / Sign-in" --> COG
    COG -.-> PRE
    U -- "HTTPS + JWT" --> APIGW
    CAL -- "/ical/token" --> APIGW
    APIGW --> LS & LL & LA & LI & LH
    LS -. "signiert URLs" .-> SSM
    LS & LL & LA & LI --> DDB
    DDB -. "Stream" .-> LC & LN
    LN -- "bei Absage" --> PUSH -.-> U
    LN -.-> SSM
    LC -- "bei Änderung" --> S3F
    LS & LA -.-> COG
    APIGW & LC & LN & LS & LL & LA & LI -.-> CW
    LC & LN & LS & LL & LA & LI -.-> XR
    CW -.-> SNS
    ECR -.-> ECS -- "Last" --> APIGW & CF
```

### Container vs. Managed Services

| Komponente | Wahl | Begründung |
|---|---|---|
| API | Lambda + API Gateway | Sporadische, stark schwankende Last (morgens Spitzen, nachts nichts) → Scale-to-Zero, 0 € im Idle |
| Datenbank | DynamoDB on-demand | Einfache Zugriffsmuster, kein eigenes Netz (Virtual Private Cloud, VPC) nötig, also auch kein Gateway für Network Address Translation (NAT), skaliert ohne Konfiguration |
| Frontend | S3 + CloudFront | Statische Single-Page-App, Cent-Beträge |
| Auth | Cognito | Managed Identity Provider, kein eigener Passwort-Code |
| Lastgenerator | **ECS Fargate (Container)** | Lang laufende, CPU-lastige Batch-Arbeit, horizontal auf N Tasks verteilbar, läuft nur während eines Tests |

Details: [ADR 0002](docs/decisions/0002-serverless-core-fargate-loadgen.md).

### Datenmodell

Single-Table-Design in DynamoDB ([ADR 0003](docs/decisions/0003-dynamodb-single-table.md)): Studiengänge, Kurse,
Termine (abgesagt bzw. Raum geändert als eigene Felder), Abos, iCal-Tokens. API-Vertrag: [`docs/api.yaml`](docs/api.yaml). Gepflegt
über den Admin-Bereich, Startdaten per Seed-Skript: Kurse und Dozierende (Nachname abgekürzt) des Studiengangs Software
Engineering aus dem öffentlichen Modulhandbuch, erzeugte Zeiten und Räume, Testkonten ohne echte Postfächer.

## Infrastructure as Code

Terraform (>= 1.10) verwaltet die gesamte Infrastruktur ([ADR 0004](docs/decisions/0004-terraform-s3-native-locking-bootstrap.md)).
GitHub Actions meldet sich dafür per OpenID Connect (OIDC) bei AWS an.

```
infra/
  bootstrap/         State-Bucket (S3, Versionierung, native Locking) + GitHub-OIDC-Rolle; lokaler State
  modules/app        eine komplette Umgebung (verdrahtet api, auth, data, frontend, monitoring)
  modules/           auth, api, data, frontend, monitoring, loadtest
  envs/dev, envs/prod  dünne Root-Module: eigener State-Key, nur Variablen unterscheiden sich
```

**Setup auf leerem Account:** ein Befehl, `scripts/deploy.sh`, siehe [Setup](#setup). In unseren beiden Accounts läuft
`infra/bootstrap` stattdessen von Hand, damit auch die CI-Rollen entstehen ([Anleitung](infra/bootstrap/README.md)).

**Teardown:** `terraform destroy` in `envs/<env>`, zuletzt optional in `bootstrap/`. Buckets und ECR sind mit
`force_destroy`/`force_delete` konfiguriert, damit kein manueller Schritt nötig ist.

**CI und Continuous Deployment (CD)** mit GitHub Actions und OIDC, ohne langlebige Access Keys ([ADR 0005](docs/decisions/0005-github-actions-oidc.md)):

| Ereignis | Aktion |
|---|---|
| Pull Request (PR) | Typecheck, Tests, `terraform plan` in der Job-Zusammenfassung |
| Merge auf `main` | `terraform apply` dev + Frontend-Deploy, in beiden Accounts |
| Tag `v*` | `terraform apply` prod nach manueller Freigabe, in beiden Accounts |

**Nachweis `destroy` → `apply` (dev, 13.12.2026, #33):**

| Schritt | Wie | Dauer | Ergebnis |
|---|---|---|---|
| Abbauen | `terraform destroy` in `infra/envs/dev` | 3:32 min | 111 Ressourcen gelöscht, ohne manuellen Schritt (Buckets mit `force_destroy`, ECR mit `force_delete`, Cognito ohne Löschschutz in dev); danach keine Tabelle, Lambda, User Pool, Bucket, ECR, VPC, Distribution, Log-Gruppe oder Alarm mit `splan-dev` mehr |
| Aufbauen | unveränderter CI-Deploy-Job (erneuter Lauf auf `main`) | 4:56 min | 111 Ressourcen angelegt, Frontend hochgeladen, Smoke-Test `/health` ok; neue CloudFront-URL |
| Testdaten | `npm run seed -- --env dev --users 100` | 1:14 min | 530 Einträge, 103 Accounts |
| Prüfung | Login als Testuser, `GET /me/subscriptions`, signierte Termin-Datei | – | 200 mit JSON, App 200 |

Was bewusst nicht mit abgebaut wird: `infra/bootstrap` (State-Bucket, OIDC-Rollen, Budget, SNS-Topic mit bestätigter
Mail-Subscription). prod hat Cognito-Löschschutz; dort vor `destroy` `deletion_protection = false` setzen und
`apply` (`infra/envs/prod/README.md`).

## Security

### Benutzer und Rollen

Cognito User Pool ([ADR 0006](docs/decisions/0006-cognito-groups-authorization.md)):

| Rolle | Wie man sie bekommt | Darf |
|---|---|---|
| Student | Self-Sign-up mit Hochschul-Mail (Pre-Sign-up-Lambda prüft die Domain) | Katalog lesen, Kurse abonnieren, eigenen Plan und iCal-Link, Account löschen |
| Dozent (`lecturer`) | Admin weist Gruppe zu | zusätzlich: **eigene** Termine absagen, Raum ändern |
| Admin (`admin`) | Seed-Skript / anderer Admin | Kurse, Termine, Räume, Rollen verwalten |

### Autorisierung

1. API Gateway: JWT-Authorizer prüft Signatur, Ablauf, Audience. Ohne gültiges Token kein Lambda-Aufruf.
2. Lambda: prüft die Gruppe aus `cognito:groups` und bei Dozierenden den Besitz (`course.lecturerId == sub`).
3. iCal: Kalender-Apps können kein JWT senden → geheime Token-URL pro User, nur als Hash gespeichert, neu erzeugbar
   ([ADR 0007](docs/decisions/0007-ical-token-urls.md)).
4. Kurse und Termine: statische Dateien unter `/catalog/`, CloudFront verlangt eine signierte URL. Sie gilt 1 Stunde und
   wird nur an angemeldete Nutzer ausgestellt ([ADR 0013](docs/decisions/0013-static-catalog-and-sessions.md)).

### Zugriff auf die AWS-Accounts

- Pro Account ein IAM-User mit Konsolen-Passwort und Multi-Faktor-Authentifizierung (Gruppe `admins`); CLI über `aws login` mit kurzlebigen
  Credentials. Keine Access Keys, Root-Keys gelöscht.
- Kein IAM Identity Center: Es setzt eine AWS Organization voraus, die den Free Plan beenden würde
  ([ADR 0012](docs/decisions/0012-two-accounts-human-access.md)).

### Least Privilege und Zero Trust

- Eine IAM-Rolle pro Lambda ([ADR 0008](docs/decisions/0008-lambda-per-domain.md)), z. B. `ical` nur `dynamodb:GetItem/Query`.
- CI-Rolle per OIDC, auf Repo und Branch/Environment eingeschränkt.
- Kein Vertrauen aufgrund des Netzwerks: jede Anfrage wird authentifiziert und autorisiert; S3-Bucket nur über CloudFront (OAC).
- Keine Secrets im Repo; falls nötig SSM Parameter Store.
- Bewusst weggelassen: AWS Web Application Firewall (WAF, Grundgebühr), stattdessen API-Gateway-Throttling ([ADR 0011](docs/decisions/0011-no-waf-no-nat.md)).

### Datenschutz

Datensparsam im Sinne der Datenschutz-Grundverordnung: Gespeichert werden nur E-Mail (Cognito), User-ID, Abos und iCal-Token-Hash, alles in `eu-central-1`.
Wer Benachrichtigungen einschaltet, speichert zusätzlich die Push-Adresse und Schlüssel des Geräts. Die Nachricht (Kurs
und Zeit) läuft Ende-zu-Ende-verschlüsselt über den Push-Dienst des Browsers, also Google, Apple, Mozilla oder Microsoft
([ADR 0014](docs/decisions/0014-cancellation-notifications.md)).
Logs enthalten keine personenbezogenen Daten (30 Tage Retention).

**Account löschen** (`DELETE /me`, Lambda `student`): Die User-ID kommt nur aus dem JWT, man kann also nur das eigene
Konto löschen. Die Reihenfolge verhindert verwaiste personenbezogene Daten:

1. iCal-Lookup `ICAL#<hash>` löschen, damit die Kalender-URL sofort 404 liefert
2. alle Items `USER#<sub>` löschen (Abos, Push-Adressen, iCal-Eintrag)
3. zuletzt den Cognito-User (`AdminDeleteUser`, IAM nur auf diesen User Pool)

Scheitert ein Schritt, existiert das Konto noch und das Löschen lässt sich einfach wiederholen; ein bereits gelöschter
Cognito-User gilt als Erfolg. Danach meldet die App den Nutzer ab. Ein schon ausgestelltes Access-Token bleibt bis zu
60 Minuten gültig, eine ausgestellte Katalog-Signatur bis zu 1 Stunde (nur Kurs- und Termindaten, ADR 0013).
Die Hochschul-Mail ist danach wieder frei für eine neue Registrierung.

### IAM-Rechte je Rolle

Stand des Terraform-Codes (`infra/modules/*`). Jede Lambda hat zusätzlich nur `logs:CreateLogStream`/`PutLogEvents` auf
ihre eigene Log-Gruppe und `xray:PutTraceSegments`/`PutTelemetryRecords` (X-Ray kennt keine Ressourcen-Rechte, daher
`*`). „Tabelle“ heißt die DynamoDB-Tabelle der Umgebung samt ihrer drei Indizes.

| Rolle | Rechte | Ressource |
|---|---|---|
| λ `student` | `dynamodb:Query`, `GetItem`, `PutItem`, `DeleteItem` | Tabelle |
| | `ssm:GetParameter` | nur der Parameter mit dem Signaturschlüssel für `/catalog/*` |
| | `cognito-idp:AdminDeleteUser` | nur der User Pool der Umgebung (Account löschen) |
| λ `lecturer` | `dynamodb:GetItem`, `Query`, `UpdateItem` | Tabelle |
| λ `admin` | `dynamodb:GetItem`, `Query`, `PutItem`, `UpdateItem`, `DeleteItem`, `BatchWriteItem` | Tabelle |
| | `cognito-idp:ListUsers`, `AdminListGroupsForUser`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup` | nur der User Pool |
| λ `ical` | `dynamodb:GetItem`, `Query` (nur lesen) | Tabelle |
| λ `catalog` | `dynamodb:Query`, `GetItem` | Tabelle |
| | `dynamodb:DescribeStream`, `GetRecords`, `GetShardIterator`, `ListStreams` | nur der Stream der Tabelle |
| | `s3:PutObject`, `DeleteObject` | nur `catalog/*` im Frontend-Bucket |
| λ `notify` | `dynamodb:Query`, `DeleteItem` (abgelaufene Push-Adressen) | Tabelle |
| | `dynamodb:DescribeStream`, `GetRecords`, `GetShardIterator`, `ListStreams` | nur der Stream der Tabelle |
| | `ssm:GetParameter` | nur der Parameter mit dem Schlüssel für Push-Nachrichten |
| λ `pre-signup`, λ `health` | keine weiteren | – |
| CloudFront (OAC) | `s3:GetObject` | Frontend-Bucket, nur für diese Distribution (`AWS:SourceArn`) |
| k6 Execution-Rolle | `ecr:BatchGetImage`, `GetDownloadUrlForLayer`; `logs:CreateLogStream`, `PutLogEvents`; `ecr:GetAuthorizationToken` (ohne Ressourcen-Rechte, `*`) | ECR-Repo und Log-Gruppe des Lastgenerators; keine Task-Rolle |
| CI `splan-gha-plan` | `ReadOnlyAccess` + State-Bucket | nur PRs und `main` dieses Repos (OIDC-`sub`) |
| CI `splan-gha-apply-<env>` | `AdministratorAccess` (bewusst, s. u.) | nur Jobs im GitHub-Environment `<env>`; prod nur Tags `v*` mit Freigabe |

Bewusste Ausnahme: Die Apply-Rollen brauchen weitreichende Rechte, weil Terraform IAM-Rollen für die Lambdas anlegt. Die
Absicherung liegt in der Vertrauensbeziehung (OIDC nur aus dem jeweiligen Environment, prod mit manueller Freigabe;
nachgewiesen in #24). Verbesserung, falls Zeit bleibt: eine Permissions Boundary für alle von Terraform erzeugten Rollen.

## Monitoring

CloudWatch und X-Ray ([ADR 0010](docs/decisions/0010-cloudwatch-xray-monitoring.md)), Modul `infra/modules/monitoring`:

- **Logs:** strukturiertes JSON (Powertools), 30 Tage Retention, keine personenbezogenen Daten: Fehler werden nur mit
  Route und Fehlermeldung geloggt, Access-Logs enthalten den `routeKey` statt des Pfads (iCal-Token, ADR 0007).
- **Tracing:** X-Ray ab der Lambda bis DynamoDB, Cognito, SSM und S3 (Powertools Tracer). HTTP APIs unterstützen kein
  X-Ray; den API-Gateway-Teil zeigen Access-Logs und Metriken.
- **Dashboard** `splan-<env>`: Alarmstatus, Requests/4xx/5xx, Latenz als Perzentile (p50/p95/p99), Lambda-Concurrency, Errors und
  Throttles, Cold Starts (Init-Dauer aus den Logs), IteratorAge des Catalog-Publishers, DynamoDB-Kapazität und Throttles,
  fachliche Kennzahlen (neue Abos, abgesagte Termine; Powertools Metrics).
- **Alarme → SNS-Topic `splan-alerts` → E-Mail.** Das Topic liegt in `infra/bootstrap` (eins pro Account), damit die
  Subscription nur einmal bestätigt werden muss und `destroy`/`apply` der Umgebungen übersteht.

| Alarm | Schwelle | Warum |
|---|---|---|
| API 5xx-Rate | > 1 % über 5 min | Fehler aller API-Lambdas, auch Timeouts und Throttles |
| API p95-Latenz | > 1 s über 5 min, erst ab etwa 200 Requests | Nutzer merken es |
| Catalog-Publisher Errors | > 0 über 5 min | kein API davor, sonst unbemerkt |
| Catalog IteratorAge | > 5 min | Änderungen kommen nicht mehr in den statischen Dateien an |
| AWS Budget | 20 / 50 / 100 % von 50 $ | in `infra/bootstrap` |

Free Tier: 10 Alarm-Metriken pro Account für dev und prod zusammen, also 5 pro Umgebung (die 5xx-Rate zählt doppelt).
Lambda-Errors und -Throttles der API-Funktionen kommen als 5xx an und stehen im Dashboard, daher kein eigener Alarm.
`notify` hat keinen: Push ist eine Zugabe, der Ausfall steht unabhängig davon im Plan und im Kalender.
Der p95-Alarm schlug anfangs bei fast jeder Nutzung an: Bei wenigen Requests bestimmt ein einziger Kaltstart den Wert.
Deshalb wertet CloudWatch ihn erst mit genug Requests aus (`evaluate_low_sample_count_percentiles`); darunter melden sich
nur Fehler und Timeouts über die 5xx-Rate.
Dashboards: 2 von 3 freien, fachliche Metriken: 4 von 10 freien.

**Alarm testen** (dev): `aws lambda invoke --function-name splan-dev-catalog --payload '{"Records":1}' --cli-binary-format raw-in-base64-out /dev/null`
lässt den Publisher scheitern; die Mail kommt nach spätestens etwa 5–10 min, die OK-Mail danach.

**Nachweis (dev, 20.11.2026):**

- Alarm: Publisher um 10:59:58 Uhr absichtlich scheitern lassen → `splan-dev-catalog-errors` um 11:01:14 Uhr auf
  `ALARM` (nach gut 1 min); Alarm- und OK-Mail kamen an.
- Tracing: iCal-Abruf mit unbekanntem Token → Trace `splan-dev-ical` (Lambda) → `DynamoDB GetItem`.
- Logs: Logs-Insights-Suche nach E-Mail-Adressen und JWTs (`eyJ…`) über alle 8 Log-Gruppen von dev, 7 Tage,
  413 Einträge: 0 Treffer.

## User Experience

PWA mit React, Vite, Tailwind und shadcn/ui ([ADR 0009](docs/decisions/0009-react-pwa-shadcn.md)).

| Tagesansicht | Dark Mode | Wochenansicht | Übersicht |
|---|---|---|---|
| <img src="docs/screenshots/plan-day.png" width="200" alt="Tagesansicht: laufender Termin, Raumänderung gelb, Ausfall rot"> | <img src="docs/screenshots/plan-day-dark.png" width="200" alt="Dieselbe Tagesansicht im Dark Mode"> | <img src="docs/screenshots/plan-week.png" width="200" alt="Wochenansicht mit Terminen je Tag"> | <img src="docs/screenshots/plan-overview.png" width="200" alt="Übersicht: alle Termine nach Wochentag, ohne Datum"> |

| Kurse suchen und abonnieren | Konto: Benachrichtigung und Kalender-Abo | Dozent: Raum ändern |
|---|---|---|
| <img src="docs/screenshots/course-search.png" width="250" alt="Kurssuche über alle Semester mit Abo-Knöpfen"> | <img src="docs/screenshots/account-ical.png" width="250" alt="Konto mit Darstellung, Benachrichtigungen und Kalender-Link"> | <img src="docs/screenshots/lecturer.png" width="250" alt="Dozentenansicht mit Eingabefeld für den neuen Raum"> |

**Admin-Bereich (Desktop):**

<img src="docs/screenshots/admin.png" width="780" alt="Admin-Bereich mit Kurstabelle und Rollenverwaltung">

Die Bilder zeigen die App mit den Seed-Daten und zwei Beispieländerungen.

### Entscheidungen

- **Studierenden-App (mobile-first):** Tagesansicht als Standard, Wischen zwischen Tagen, Wochenansicht,
  Übersicht aller Termine nach Wochentag,
  Sprung zu einem Datum, Ausfälle und Raumänderungen mit Farbe, Symbol und Text. Kurse findet man über Studiengang und
  Semester oder per Suche über alle Semester. Den iCal-Link kopiert man mit einem Tipp.
- **Admin-/Dozentenbereich (`/admin`, desktop-optimiert):** Tabellen und Formulare für Kurse, Termine, Rollen;
  Dozierende sehen nur ihre Kurse und blättern wie im Plan durch die Wochen, um auch langfristig abzusagen oder Räume
  zu ändern.
- **Installierbar:** Web-App-Manifest, Icons (auch maskierbar für Android), `apple-touch-icon` für iOS; ein ausblendbarer
  Hinweis erklärt den Weg zum Homescreen.
- **Offline (#35):** Ein Service Worker (`vite-plugin-pwa`) hält die App selbst vor; der zuletzt geladene Plan liegt im
  Gerät und erscheint ohne Netz mit dem Hinweis „Nicht aktuell: Stand von …“. Die Katalog-Dateien cacht der Service
  Worker bewusst nicht (stündlich wechselnde Signatur). Beim Abmelden wird der gespeicherte Plan gelöscht.
- **Benachrichtigung bei Ausfall (#36):** Unter „Konto“ einschaltbar, je Gerät; erst dieser Tipp fragt nach der
  Berechtigung. Antippen der Nachricht öffnet den Plan am betroffenen Tag. Auf dem iPhone nur in der installierten App
  ([ADR 0014](docs/decisions/0014-cancellation-notifications.md)).
- **Farben:** HHN-Blau als Hauptfarbe. Dark Mode folgt dem System oder ist unter „Konto“ fest einstellbar, auch für native
  Elemente (`color-scheme`).
- **Barrierefreiheit:** shadcn/ui basiert auf Radix (Tastaturbedienung, Accessible Rich Internet Applications), sichtbarer Tastaturfokus, Tabellen mit `caption` und Spaltenköpfen,
  Statusmeldungen mit `role="status"`/`role="alert"`.

### Usability-Test

Drei Studierende haben am 29. und 30.12.2026 auf eigenen Smartphones (Android und iPhone) je neun Aufgaben gelöst
([Auswertung](docs/usability/auswertung.md)):

- 26 von 27 Aufgaben ohne Hilfe gelöst; den Ausfall fanden alle in höchstens 20 Sekunden.
- System Usability Scale: im Mittel 93,3 von 100. Bei drei Personen ist das eine Tendenz, kein Beleg.
- Größte Hürde war der Weg zum Homescreen. Daraus entstanden der Hinweis in der App und acht weitere Verbesserungen, etwa
  die gelbe Raumänderung und der nächste Termin an freien Tagen.

### Lighthouse

**Messung (mobil, angemeldet, Produktions-Build gegen dev, 20.11.2026):**

| Seite | Accessibility | Best Practices |
|---|---|---|
| Plan (mit Terminen) | 100 | 100 |
| Kurssuche | 100 | 100 |
| Verwaltung (Admin) | 100 | 100 |

Chrome meldet keine Installierbarkeits-Fehler (`Page.getInstallabilityErrors`).

## Scalability & Load Testing

**Was skaliert wie:** Lambda skaliert pro Anfrage (Concurrency), DynamoDB on-demand pro Request,
API Gateway und CloudFront managed. Engpässe: Lambda-Concurrency-Quota des Accounts, Cognito-Auth-Quotas.

**Lastprofil „Semesterstart 7:45 Uhr“** (HHN ~8.000 Studierende):

- Ramp-up auf ~2.000 virtuelle User (VUs) in 10 min (Ziel ~100–200 req/s), danach Spike auf 5×
- Mix: 80 % Plan lesen, 15 % Kurse abonnieren, 5 % iCal-Abruf
- Tokens für Testuser werden im k6-Setup einmalig geholt (Cognito-Auth-Quotas)

**Werkzeug:** k6 als Container auf ECS Fargate, N parallele Tasks, Ergebnisse in CloudWatch Logs.
Der Lasttest läuft gegen dev im Referenz-Account `048861330600`.

**Aufgezeichnete Metriken:** p50/p95/p99-Latenz, Fehlerrate, req/s (k6); Lambda `ConcurrentExecutions`, Throttles,
Cold Starts, DynamoDB-Consumed-Capacity (CloudWatch).

Ablauf und Skripte: [`loadtest/README.md`](loadtest/README.md), Auswertung mit `scripts/loadtest-report.py`.

### Ergebnisse (dev, 08.12.2026)

10 Fargate-Tasks (je 2 virtuelle Prozessoren (vCPU), 4 GiB), 100 Testuser, `PEAK_VUS=2000`: Ramp-up auf 2.000 VUs in 10 min, 2 min halten,
Spike auf 10.000 VUs, 2 min halten. Zwei Läufe: einmal mit dem konfigurierten Throttling der API (200 req/s, Burst 400),
einmal vorübergehend mit 2.000/4.000, um die Skalierung dahinter zu sehen.

| | Lauf 1: Throttling 200/400 | Lauf 2: Throttling 2.000/4.000 |
|---|---|---|
| k6-Schwellen (p95 < 500 ms, Fehler < 1 %) | verletzt (Exit 99) | eingehalten (Exit 0) |
| Katalog-Dateien (`kind:catalog`) | 1.596.000 Requests, 0 Fehler, p95 3–4 ms | 1.702.000 Requests, 0 Fehler, p95 3–4 ms |
| API (`kind:api`) | 208.000 Requests, **51 % mit 429** | 181.000 Requests, 0 Fehler, p95 127–132 ms |
| API-Spitze (Minutenmittel) | 871 req/s | 694 req/s |
| API 5xx | 0 | 0 |
| λ `student` / `ical` max. gleichzeitig | 112 / 23 | 64 / 32 |
| Lambda-Throttles, Lambda-Errors | 0, 0 | 0, 0 |
| DynamoDB verbrauchte Read / Write Capacity Units (RCU / WCU), Throttle-Events | 108.000 / 79.000, 0 | 179.000 / 147.000, 0 |
| Cache-Hit-Rate `/catalog/*` (`X-Cache`) | – (Metrik erst ab Lauf 2) | ≈ 100 % |

p95/p99 sind Spannen über die 10 Tasks; k6 läuft in derselben Region, echte Smartphones sehen mehr Netzwerklatenz.

![Lasttest dev: API-Anfragen und gleichzeitige Lambdas](docs/img/loadtest-dev-2026-12-08.png)

**Was man sieht:**

- **Die statischen Dateien tragen die Last (ADR 0013).** Rund 90 % aller Requests sind Termin-Dateien; CloudFront liefert
  sie fast vollständig aus dem Cache, ohne Lambda und DynamoDB, auch beim Spike auf 10.000 VUs mit p95 ≤ 4 ms.
- **Lambda skaliert unsichtbar mit:** Die gleichzeitigen Ausführungen folgen der Last (Diagramm) und bleiben mit
  höchstens ~100 weit unter der Account-Quota von 1.000. Keine Throttles, keine Errors, DynamoDB on-demand ohne
  Throttle-Events.
- **Das API-Throttling greift, aber pro Route:** Die 200 req/s gelten für jede Route einzeln (HTTP-API-Stage-Default),
  deshalb erreichte die API in Lauf 1 trotzdem 871 req/s. Beim Spike wurden 51 % der API-Requests mit 429 abgewiesen
  (Access-Log: Abonnieren `PUT`/`DELETE` 68.000, `GET /me/subscriptions` 26.000, iCal 11.000). Wer ohne Signatur
  bleibt, versucht `GET /me/subscriptions` beim nächsten Öffnen erneut; das verstärkt die Last auf dieser Route.
- **Der Engpass ist also eine Einstellung, keine Kapazitätsgrenze:** Mit 2.000/4.000 lief derselbe Test fehlerfrei.
- **`ical` ist der langsamste Pfad** (Lambda-Dauer p95 bis 629 ms, N+1 Abfragen je Feed); Kalender-Apps fragen aber
  selten ab, siehe Kostenvergleich in #31.

**Konsequenzen:** Das Throttling bleibt als Schutz vor Missbrauch und Kostenexplosion, wird für prod aber an der
gemessenen Spitze ausgerichtet (Entscheidung in #30).

### Kosten der beiden Läufe

Mengen aus CloudWatch und den k6-Summaries, Listenpreise `eu-central-1` aus der AWS Pricing API (08.12.2026), ohne
Free Tier:

| Posten | Menge | Preis | Kosten |
|---|---|---|---|
| Fargate ARM vCPU | 11,4 vCPU-h (10 Tasks × 2 vCPU × 2 × ~17 min) | 0,03725 $/vCPU-h | 0,43 $ |
| Fargate ARM Speicher | 22,8 GB-h | 0,00409 $/GB-h | 0,09 $ |
| Öffentliche IPv4 der Tasks | 5,7 h | 0,005 $/h | 0,03 $ |
| API Gateway HTTP API | 389.000 Requests (inkl. 429) | 1,20 $/Mio. | 0,47 $ |
| Lambda Requests / Rechenzeit | 283.000 / 4.200 GB-s | 0,20 $/Mio. / 0,0000133 $/GB-s | 0,06 $ / 0,06 $ |
| DynamoDB Lesen / Schreiben | 287.000 Read / 227.000 Write Request Units | 0,1525 / 0,7625 $/Mio. | 0,04 $ / 0,17 $ |
| CloudFront HTTPS-Requests | 3,3 Mio. | 1,20 $/Mio. | 3,96 $ |
| CloudFront Datenübertragung | ≤ 23 GB (k6 `data_received`, obere Grenze) | 0,085 $/GB | ≤ 1,96 $ |
| **Summe Listenpreis** | | | **≈ 7,30 $** |

Tatsächlich bezahlt (aus dem Guthaben des Free Plans) wird davon nur gut 1 $: CloudFront (10 Mio. Requests und 1 TB im
Monat) und Lambda liegen im dauerhaften Free Tier. Übrig bleiben Fargate, DynamoDB und je nach Free-Tier-Stand
API Gateway.

**Hinweis für den Preisvergleich (#31):** CloudFront kostet in Frankfurt pro HTTPS-Request so viel wie API Gateway. Der
statische Weg spart Lambda und DynamoDB, lädt aber eine Datei pro Kurs; im Test machen die Katalog-Dateien den größten
Posten aus. k6 überzeichnet das: Es hat keinen Browser-Cache, während die App die Dateien 60 s cacht
(`Cache-Control: max-age=60`) und nur beim Öffnen lädt. Ob „statisch“ jenseits des Free Tiers günstiger ist, entscheidet
deshalb die Zahl der Planaufrufe pro Nutzer und Tag und die Kurse pro Plan; das rechnet #31.

## Pricing

Kostenmodell als Skript statt Pricing Calculator: [`scripts/pricing.py`](scripts/pricing.py) enthält alle Annahmen
und Listenpreise (AWS Price List API, `eu-central-1`, Stand 08.12.2026) und erzeugt die Tabellen unten. So sind die
Annahmen versioniert und jede Änderung ist mit einem Aufruf neu gerechnet. Alle Werte in US-Dollar für eine Instanz
(ein Account, eine Umgebung), Free Tier nur der dauerhafte (nicht die 12-Monats-Angebote). Time to
Live (TTL) ist die Zeit, die eine Antwort im Cache gültig bleibt.

### Idle

Cost Explorer, ruhiger Zeitraum 22.11.–07.12.2026 (16 Tage ohne Entwicklung), Kosten vor Credits: Die Dienste der App
(S3, API Gateway, DynamoDB, Lambda, CloudFront, Cognito, CloudWatch, X-Ray, SNS) kosteten zusammen **0,0009 $**,
hochgerechnet **< 0,01 $ pro Monat**. Ziel „Idle nahe 0 €“ erreicht. Dabei aufgefallen: eine nicht zum Projekt gehörende
Instanz der Elastic Compute Cloud („Test-Server“, t3.micro in eu-north-1, Port 22 offen für `0.0.0.0/0`, ~12 $/Monat) aus einer Übung vom
05.10.; am 08.12. beendet. Der Lastgenerator verursacht im Idle nur ECR-Speicher (ein Image, wenige Cent).

**Bewusst vermieden, weil sie auch ohne Last kosten** ([ADR 0011](docs/decisions/0011-no-waf-no-nat.md)): NAT Gateway,
Load Balancer, dauerhaft laufende Datenbank oder Tasks, WAF, Secrets Manager, Route-53-Hosted-Zone.

### Annahmen (pro aktivem Nutzer und Semestermonat)

| Annahme | Wert | Begründung |
|---|---|---|
| Monatlich aktive Nutzer, Monthly Active Users (MAU) | alle Studierenden | wer die App im Monat mindestens einmal öffnet, zählt einmal; im Semester ist das fast jeder |
| App-Öffnungen | 60 (3 pro Vorlesungstag, 20 Tage) | morgens, zwischen den Vorlesungen, abends |
| Kurse pro Plan | 6 | typisches Semester |
| Abo-Änderungen | 4 | vor allem zum Semesterstart |
| Nutzer mit iCal-Abo | 30 % | ein Teil nutzt lieber die Kalender-App |
| iCal-Abruf-Intervall | 60 min (Vergleich 15 min / 8 h) | Google fragt alle paar Stunden ab, Apple lässt 5–60 min zu |
| Lambda-Dauer, Log-Volumen | 43,5 ms `student`, 150 ms `ical`; 900 B Log je Request | gemessen im Lasttest (#30) |
| Dateigrößen | Termin-Datei 7,9 KB (0,8 KB gzip über CloudFront), iCal 3,8 KB je Kurs (unkomprimiert) | gemessen in dev |

### Kosten je Szenario (Semestermonat, mit dauerhaftem Free Tier)

| Szenario | Nutzer (MAU) | API-Requests | Kosten/Monat | ohne Cognito | Kosten/User/Monat |
|---|---|---|---|---|---|
| 1 Hochschule (HHN) | 8.000 | 2.240.000 | 11,28 $ | 11,28 $ | 0,14 ct |
| 10 Hochschulen | 100.000 | 28.000.000 | 1.478,60 $ | 128,60 $ | 1,48 ct |
| Alle deutschen Hochschulen | 2.900.000 | 812.000.000 | 47.661,26 $ | 4.311,26 $ | 1,64 ct |

### Aufschlüsselung nach Dienst (Kosten/Monat, mit Free Tier)

| Dienst | 1 Hochschule (HHN) | 10 Hochschulen | Alle deutschen Hochschulen |
|---|---|---|---|
| API Gateway | 2,69 $ | 33,60 $ | 974,40 $ |
| Lambda | 0,25 $ | 11,79 $ | 496,98 $ |
| DynamoDB | 2,13 $ | 26,63 $ | 772,17 $ |
| CloudFront | 0,00 $ | 31,20 $ | 1.240,80 $ |
| Datentransfer ab API | 0,00 $ | 0,00 $ | 161,00 $ |
| Cognito (Essentials) | 0,00 $ | 1.350,00 $ | 43.350,00 $ |
| CloudWatch Logs | 0,00 $ | 12,73 $ | 457,25 $ |
| X-Ray | 6,22 $ | 12,66 $ | 208,66 $ |

### Cognito: Essentials (heute) vs. Lite (nach 10.000 freien MAU)

| Szenario | Essentials | Lite | Ersparnis |
|---|---|---|---|
| 1 Hochschule (HHN) | 0,00 $ | 0,00 $ | – |
| 10 Hochschulen | 1.350,00 $ | 495,00 $ | 855,00 $ (63 %) |
| Alle deutschen Hochschulen | 43.350,00 $ | 10.810,00 $ | 32.540,00 $ (75 %) |

### Planabruf: statische Dateien (heute) vs. Lambda (`GET /me/schedule`)

Nur der Planabruf (alle App-Öffnungen eines Monats). Listenpreis ohne Free Tier und, weil der Free Tier pro Account gilt, zusätzlich mit Free Tier, wenn der Planabruf ihn allein nutzt.

| Szenario | statisch je Kurs (heute) | Lambda (vorher) | statisch gebündelt (Option) | mit Free Tier: heute / Lambda / gebündelt |
|---|---|---|---|---|
| 1 Hochschule (HHN) | 7,41 $ (+21 %) | 6,11 $ | 5,01 $ (-18 %) | 2,73 $ / 2,95 $ / 2,73 $ |
| 10 Hochschulen | 70,26 $ (+30 %) | 54,00 $ | 40,31 $ (-25 %) | 50,01 $ / 38,15 $ / 18,81 $ |
| Alle deutschen Hochschulen | 1.865,13 $ (+34 %) | 1.393,68 $ | 996,52 $ (-28 %) | 1.763,95 $ / 1.375,49 $ / 879,30 $ |

### iCal: Lambda (heute) vs. CloudFront-Cache (TTL 60 min)

Nur die iCal-Abrufe, 30 % der Nutzer mit Abo, Listenpreis ohne Free Tier. 10 Hochschulen, je Abruf-Intervall:

| Abruf-Intervall | Abrufe/Monat | Lambda ohne gzip (bis #78) | Lambda + gzip (heute) | Cache | Cache + gzip |
|---|---|---|---|---|---|
| 15 min | 86.400.000 | 510,43 $ | 352,27 $ (-31 %) | 359,02 $ (-30 %) | 209,65 $ (-59 %) |
| 60 min | 21.600.000 | 132,22 $ | 92,68 $ (-30 %) | 155,68 $ (+18 %) | 118,34 $ (-11 %) |
| 480 min | 2.700.000 | 21,91 $ | 16,97 $ (-23 %) | 24,85 $ (+13 %) | 20,18 $ (-8 %) |

Je Szenario, beide Wege mit gzip; in Klammern der Unterschied des Caches zu heute:

| Szenario | alle 15 min: heute / Cache | alle 60 min: heute / Cache |
|---|---|---|
| 1 Hochschule (HHN) | 33,84 $ / 22,44 $ (-34 %) | 13,08 $ / 15,13 $ (+16 %) |
| 10 Hochschulen | 352,27 $ / 209,65 $ (-40 %) | 92,68 $ / 118,34 $ (+28 %) |
| Alle deutschen Hochschulen | 10.043,35 $ / 5.907,41 $ (-41 %) | 2.515,45 $ / 3.259,43 $ (+30 %) |

### Schwelle: ab wann Container günstiger wären

Mindestbetrieb mit Containern (2 Fargate-Tasks à 0,25 vCPU/0,5 GB, 1 Application Load Balancer mit 1 Kapazitätseinheit, rund um die Uhr): 42,13 $/Monat. API Gateway + Lambda kosten 1,55 $ je Mio. Requests. Gleichstand bei rund 27.269.858 API-Requests/Monat (≈ 11 req/s im Mittel).

### Was daraus folgt

- **Cognito ist ab 10 Hochschulen fast die ganze Rechnung** (je rund 91 %): Essentials kostet 0,015 $ pro MAU nach
  10.000 freien. Die Stufe Lite kostet 63–75 % weniger, bietet aber nur die klassische Hosted UI statt Managed Login.
  Für eine Hochschule (8.000 MAU) ist Cognito kostenlos.
- **Bei einer Hochschule ist X-Ray der größte Posten** (6 von 11 $): Lambda zeichnet fest 1 Request pro Sekunde plus
  5 % auf; die Rate lässt sich bei Lambda nicht einstellen. Abschalten (PassThrough) würde in prod alle Traces kosten,
  weil die HTTP API keine Trace-Header sendet; für ~6 $ im Monat behalten wir X-Ray.
- **Planabruf (ADR 0013): Eine Datei pro Kurs ist zum Listenpreis 21–34 % teurer als der alte Lambda-Weg.** CloudFront
  kostet pro Request so viel wie API Gateway, und der Plan lädt 6 Dateien statt einem Request. Bei einer Hochschule
  gleicht der Free Tier von CloudFront das aus. Der Grund für ADR 0013 war die Last (Lasttest: Lambda-Concurrency und
  DynamoDB bleiben beim Spike ruhig, p95 ≤ 4 ms), nicht der Preis. Mit **einer Datei pro Studiengang und Semester**
  wäre der statische Weg auch 18–28 % günstiger als Lambda; das wäre die nächste Optimierung.
- **iCal: gzip in der Lambda spart 23–31 %** ohne neue Infrastruktur (umgesetzt in #78), weil die Datenübertragung dominiert und API
  Gateway nicht komprimiert. Ein CloudFront-Cache lohnt sich erst, wenn Kalender-Apps öfter abfragen, als die TTL lang
  ist: bei 15 min je nach Größe 34–41 % günstiger als heute, bei stündlichem Abruf 16–30 % teurer, weil der Cache nie
  trifft.
- **Container statt Lambda:** Der Gleichstand liegt bei rund 27 Mio. API-Requests im Monat, also etwa bei 10
  Hochschulen. Container müssten aber für die Spitze zum Semesterstart ausgelegt sein (Lasttest: ~700 req/s für die
  API), nicht für den Mittelwert von 11 req/s; damit bleibt Lambda bis deutlich darüber günstiger und braucht keinen
  Betrieb.
- **Kosten pro Nutzer:** 0,14 ct im Monat bei einer Hochschule, 1,5–1,6 ct darüber, davon über 1 ct Cognito.

Kosten des Lasttests: siehe [Scalability & Load Testing](#scalability--load-testing) (≈ 7,30 $ Listenpreis, ≈ 1,20 $
außerhalb des Free Tiers).
