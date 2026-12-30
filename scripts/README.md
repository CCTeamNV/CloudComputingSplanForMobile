# scripts

- `deploy.sh [dev|prod]`: ganze App in den angemeldeten AWS-Account bringen (README, Setup)
- `upload-frontend.sh dev|prod`: gebautes Frontend hochladen, von `deploy.sh` und CI genutzt

## Seed

Legt den gleichen Ausgangsstand in einer Umgebung an (ADR 0012):

- Studiengänge SEB und WIB. Die 34 SEB-Kurse mit Semester und Dozierenden stammen aus dem öffentlichen Modulhandbuch
  (`seb-courses.ts`, SPO 4, Stand 16.02.2025; ohne Praxissemester, Thesis, Kolloquium, Studium Generale). Zeiten und
  Räume stehen dort nicht: `seed-plan.ts` erzeugt einen Wochenplan ohne Überschneidungen je Semester und Dozent:in.
- Wöchentliche Termine des laufenden Semesters (ohne Weihnachtspause)
- Cognito-User per `AdminCreateUser` ohne E-Mail-Versand, alle auf der Testdomain `loadtest.example.com`:
  `admin@…` (Gruppe `admin`), je Dozent:in aus dem Modulhandbuch `vorname.n@…` (Gruppe `lecturer`; Name als Titel,
  Vorname und Anfangsbuchstabe des Nachnamens, z. B. „Prof. Dr. Thomas F.“; bei mehreren Dozierenden bekommt die erste Person den Kurs in der Dozentenansicht), dazu die fiktiven
  `dozent.beispiel@…` und `dozent.muster@…`, und `k6-001@…` bis `k6-<N>@…` (Studierende, abonnieren alle
  SEB-Kurse des 3. Semesters)

```bash
export AWS_PROFILE=splan
npm run seed -- --env dev --users 100 --prune   # SEED_PASSWORD aus .env
```

- Liest `table_name` und `user_pool_id` aus `terraform output` in `infra/envs/<env>`.
- `SEED_PASSWORD` gilt für alle Seed-User (Policy: ≥ 12 Zeichen, Groß-/Kleinbuchstaben, Ziffer). Nicht ins Repo.
- `--prune` entfernt SEB-Kurse, die nicht mehr im Plan stehen (etwa die alten Beispielkurse), mit ihren Terminen und
  den Abos der Testuser.
- `--refresh-courses` überschreibt die Kurs-Einträge (Name, Dozent:in) mit dem Plan; Termine und Absagen bleiben.
- `--reset-passwords` setzt `SEED_PASSWORD` auch für bestehende Seed-User.
- Idempotent: Items werden nur geschrieben, wenn ihr Key fehlt (Termin-IDs sind aus Kurs + Start abgeleitet),
  bestehende User werden wiederverwendet. Ein zweiter Lauf meldet `created 0` und überschreibt keine Absagen oder
  Raumänderungen aus der App.
