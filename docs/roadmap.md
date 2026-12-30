# Roadmap bis zur Abgabe am 18.01.2027

Rollen: **A** = Frontend/UX, **B** = Infra/Backend. B und bisher auch A hat Noa umgesetzt.
Jeder PR wird von der anderen Person reviewt. Jede Person betreibt dev und prod im eigenen Account (ADR 0012).
Grundsatz: früh deployen, jede Woche läuft `main` auf dev.

Stand: 09.12.2026. M0–M2 und M4 fertig, M3 bis auf Gerätetests/Usability (#26) und `v1.0.0` (#27). Lasttest mit zwei
Läufen bis 10.000 VUs (#30) und Preisrechnung (#31) liegen im README. Nice-to-have Offline-Cache (#35) als PR #79,
für Benachrichtigungen (#36) ein ADR-Vorschlag (0014). Offen bis zur Abgabe: #26 (Teampartner), #27, #32, #33
(dev ~20 min weg, Zeitfenster absprechen), #34 und #5 (zweiter Account).

## M0: Fundament (bis 01.11.)

Account-Setup, **jede Person im eigenen Account**:

- [ ] AWS Budget mit Alarmen bei 20/50/100 % von 50 $ (Noa: erledigt, `splan-monthly`; Teampartner: offen, #5)
- [ ] IAM-User in Gruppe `admins` mit MFA, `aws login` eingerichtet, Root-Access-Keys gelöscht (Noa: erledigt; Teampartner: offen, #5)
- [x] Lambda-Concurrency-Quota prüfen; im Referenz-Account auf 1.000 erhöhen (genehmigt: 1.000)

Projekt:

- [x] B: `infra/bootstrap` (State-Bucket, OIDC-Rolle), `envs/dev`, CI-Workflow plan/apply (#3, #4)
- [x] B: Walking Skeleton: `GET /health`-Lambda hinter API Gateway (#4)
- [x] A: Vite-React-App mit Tailwind und shadcn/ui, auf S3/CloudFront deployt (#38, #41)
- [x] A+B: API-Vertrag (`docs/api.yaml`) und Datenmodell (ADR 0003) entworfen; gemeinsam reviewen
- [x] A+B: Repo-Konventionen, npm workspaces, Lint/Format, PR-Template (#40)

## M1: Login und persönlicher Plan (bis 15.11.)

- [x] B: Modul `auth` (Cognito, Pre-Sign-up-Lambda, Gruppen) (#43)
- [x] B: Modul `data` (DynamoDB), Seed-Skript (Studiengang SEB, Admin-/Dozenten-/Testuser) (#42, #44, #48)
- [x] B: Lambda `catalog` als Publisher statischer JSON-Dateien, Lambda `student` (Abos, signierte URLs; ADR 0013) (#45, #46, #47, #49)
- [x] A: Sign-up/Sign-in (#54), Kurssuche mit Filter, Abonnieren (#56), Tages- und Wochenansicht (#57)

## M2: Pflege, Änderungen, iCal (bis 29.11.)

- [x] B: Lambdas `admin`, `lecturer`, `ical`; Besitzprüfung für Dozierende (#50, #51, #52)
- [x] A: `/admin`-Bereich (Kurse, Termine, Rollen) (#61, Backend-Fix #60), Dozentenansicht (eigene Termine absagen,
  Raum ändern) (#59)
- [x] A: Markierung von Ausfällen/Raumänderungen im Plan, iCal-Link kopieren und neu erzeugen (#58)

## M3: Betrieb und prod (bis 13.12.)

- [x] B: Modul `monitoring` (Dashboard, 4 Alarme inkl. `IteratorAge`, X-Ray, SNS-Topic im Bootstrap), fachliche
  Metriken; Alarm-Test, Trace und Log-Stichprobe in dev nachgewiesen (#62, #63)
- [x] B: `envs/prod` über gemeinsames Modul `app`, Tag-Deploy mit Freigabe; Trust Policy nachgewiesen, prod geseedet
  (#64, `v0.1.0`)
- [x] B: Account löschen (DSGVO) (#53, #54)
- [ ] A: UX-Feinschliff (#26): PWA, Dark Mode, Fokus, Offline-Hinweis, Lighthouse 100/100 erledigt (#67); Leitfaden und Vorlagen
  in PR #70; Usability-Test mit 3 Kommiliton:innen ausgewertet (#84), Befunde umgesetzt und auf iPhone und Android
  geprüft (#99); offen: Hinweis auf den nächsten Termin (#100)
- [ ] A+B: erstes Release `v1.0.0` auf prod (#27)

## M4: Lasttest (bis 20.12.)

- [x] B: Modul `loadtest` (VPC mit öffentlichen Subnetzen, ECR, Fargate-Task), Startskript für N Tasks (#72, #74;
  Nachweis „destroy entfernt alles“ mit #33)
- [x] A: k6-Szenario „Semesterstart 7:45 Uhr“ + Spike, Testuser-Tokens im Setup über eigenen Cognito-Client nur in dev (#73)
- [x] A+B: Testläufe gegen dev, Dashboards und k6-Ergebnisse sichern, Engpässe beheben (#75): Throttling pro Route
  als Engpass, prod danach auf 1000/2000 (#78)

## Puffer (21.12.–06.01.)

Nur Fehlerbehebung. Nice-to-haves (Offline-Cache, Benachrichtigungen) nur, wenn M0–M4 vollständig sind.

## M5: Dokumentation und Präsentation (bis 15.01.)

- [x] A+B: Pricing-Szenarien (Modell `scripts/pricing.py` statt Pricing Calculator), Kosten des Lasttests (#75, #76);
  daraus gzip für iCal umgesetzt (#78)
- [ ] A: Screenshots für User Experience (#32)
- [ ] B: `destroy` → `apply` auf leerem Zustand durchspielen und dokumentieren (#33; prod hat Cognito-Löschschutz,
  siehe `infra/envs/prod/README.md`)
- [ ] A+B: alle README-TODOs schließen, Architekturdiagramm aktualisieren (Stand: `docs/splan-architektur.html`), Präsentation proben (#34);
  IAM-Tabelle im Security-Abschnitt erledigt (#77)

## 18.01.2027: Abgabe

## Backlog (Nice-to-have)

- [ ] Offline-Cache: Service Worker (`vite-plugin-pwa`) und zuletzt geladener Plan mit Stand (#35, PR #79)
- [ ] Benachrichtigung bei Ausfall abonnierter Kurse (#36): Variantenvergleich in ADR 0014 (vorgeschlagen)
