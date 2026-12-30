# 0014: Benachrichtigung bei Ausfall per Web-Push

- Status: akzeptiert
- Datum: 2026-12-09, umgesetzt 2026-12-30 (#36)

## Kontext

Heute markiert die App Ausfälle und Raumänderungen im Plan (#22), der Kalender bekommt sie über den iCal-Feed. Wer
die App nicht öffnet, merkt einen kurzfristigen Ausfall aber erst im Hörsaal. #36 (Nice-to-have) verlangt einen
aktiven Hinweis an alle, die den Kurs abonniert und zugestimmt haben, und vorher diesen Variantenvergleich.

Randbedingungen:

- Nur mit Opt-in, kein Versand ohne Zustimmung; Widerruf jederzeit.
- Idle-Kosten nahe 0 €, kein Dienst mit Grundgebühr ohne ADR (ADR 0011).
- Keine eigene Domain, die App läuft unter `*.cloudfront.net` (ADR 0011).
- Personenbezogene Daten nur, wenn nötig, und beim Löschen des Kontos mit weg (README, Datenschutz).
- Auslöser ist ein Termin, der von „nicht abgesagt“ auf „abgesagt“ wechselt, egal ob Dozent (#21) oder Admin (#20).

Heute fehlt dafür der Weg vom Kurs zu seinen Abonnent:innen: Abos liegen nur als `USER#<sub>` / `SUB#<courseId>`
(ADR 0003). Der DynamoDB-Stream, der schon den Catalog-Publisher speist (ADR 0013), sieht aber jede Absage.

## Optionen

1. **E-Mail über Amazon SES**
   - Erreicht alle, auch ohne installierte App; die Hochschul-Mail kennt Cognito schon.
   - Neue Accounts sind in der SES-Sandbox: Versand nur an verifizierte Adressen, höchstens 200 Mails/Tag. Für echte
     Nutzer braucht es einen Antrag auf Produktionszugang, der Tage dauern oder abgelehnt werden kann.
   - Absender braucht eine verifizierte Identität. Ohne eigene Domain bliebe nur eine einzelne Absenderadresse, deren
     Domain (z. B. `hs-heilbronn.de` oder ein Freemailer) SES nicht als Absender autorisiert; je nach DMARC-Policy
     landen die Mails im Spam oder werden abgelehnt. Eine eigene
     Domain bedeutet Domainkosten und eine Route-53-Hosted-Zone (0,50 $/Monat, gegen ADR 0011).
   - Kosten 0,10 $ je 1.000 Mails.
2. **Web-Push** (Push API + Service Worker, VAPID)
   - Kostenlos über die Push-Dienste der Browser (Google, Apple, Mozilla); kein Antrag, keine Domain nötig.
   - Den Service Worker gibt es seit #35 schon.
   - Erreicht nur Geräte, auf denen jemand zugestimmt hat. Auf dem iPhone nur, wenn die App zum Home-Bildschirm
     hinzugefügt ist (iOS 16.4+); im Usability-Test (#26) prüfen.
   - Pro Gerät ein Push-Abo (Endpoint-URL und Schlüssel) speichern; das sind personenbezogene Daten.
3. **SMS über SNS** – Telefonnummern als zusätzliche personenbezogene Daten, Kosten pro SMS, Absender-Registrierung;
   für ein Nice-to-have unverhältnismäßig.
4. **Nichts Neues** – Markierung im Plan und iCal-Feed reichen; Kalender-Apps zeigen den Ausfall nach ihrem nächsten
   Abruf (Stunden bei Google).

## Entscheidung

**Option 2, Web-Push**, weil sie ohne Antrag, Domain und Grundgebühr auskommt und auf den Service Worker aus #35
aufsetzt. E-Mail bleibt Ausbaustufe, falls eine eigene Domain dazukommt.

Umsetzung:

1. **Vertrag** (`docs/api.yaml`): `PUT /me/push-subscriptions` (Body: Push-Abo des Browsers) und
   `DELETE /me/push-subscriptions` (Body: Endpoint), Lambda `student`.
2. **Daten** (ADR 0003 ergänzt):
   - Push-Abo: `USER#<sub>` / `PUSH#<sha256(endpoint)>` mit Endpoint und Schlüsseln. Liegt unter `USER#`, wird also
     beim Löschen des Kontos mit entfernt.
   - Neuer sparser Index **GSI3** nur auf Abo-Items: `GSI3PK = SUBSCRIBERS#<courseId>`, Projektion `KEYS_ONLY`. Neue
     Abos bekommen das Attribut beim Schreiben; bei bestehenden trägt `student` es nach, sobald jemand
     Benachrichtigungen einschaltet (nur dann wird es gebraucht). So entfällt ein Migrationsskript.
3. **Auslöser**: neue Lambda `notify` als zweiter Verbraucher des Streams, gefiltert auf `SESSION#`-Items mit
   `OldImage.cancelled = false` und `NewImage.cancelled = true`. Sie liest die Abonnent:innen über GSI3, deren
   `PUSH#`-Items und schickt je Gerät eine Nachricht („Cloud Computing am Mo, 14.12., 08:00 fällt aus“), nur für Termine
   in der Zukunft. Antwortet der Push-Dienst mit 404/410, wird das Push-Abo gelöscht.
   - Verschlüsselung und Signatur übernimmt die Bibliothek `web-push`, statt Kryptografie selbst zu schreiben.
   - Die Endpoint-URL kommt vom Client. `student` nimmt nur Adressen der bekannten Push-Dienste an, damit `notify` nie
     beliebige Server aufruft (Server-Side Request Forgery), und höchstens 10 Geräte pro Konto.
   - Kommt ein Stream-Batch nach einem Fehler doppelt, ersetzt die zweite Nachricht auf dem Gerät die erste (`tag`).
4. **Schlüssel**: VAPID-Schlüsselpaar wie der Katalog-Schlüssel aus ADR 0013 per `tls_private_key` (ECDSA P-256) in
   Terraform; der private Teil liegt als SecureString in SSM (nur `notify` darf lesen), der öffentliche kommt in
   `config.json`.
5. **Frontend**: Schalter „Bei Ausfall benachrichtigen“ unter Konto; erst ein Tipp darauf fragt die Berechtigung an.
   Der Service Worker zeigt die Nachricht und öffnet beim Antippen den Plan am betroffenen Tag. Abmelden entfernt das
   Push-Abo des Geräts.

Rechte (ADR 0008): `notify` bekommt `dynamodb:Query` auf Tabelle und GSI3, `DeleteItem` für tote
Push-Abos, Stream lesen, `ssm:GetParameter` auf den VAPID-Schlüssel. `student` bekommt keine neuen Rechte.

## Konsequenzen

- Keine Grundkosten. Pro Absage eine Lambda-Ausführung plus je Abonnent:in eine Query; bei 300 Abonnent:innen eines
  Kurses wenige Cent pro Tausend Absagen. Die Push-Dienste selbst kosten nichts.
- Ein neuer Index kostet zusätzliche Schreibvorgänge nur auf Abo-Items (sparser Index), nicht auf Terminen.
- Neu gespeicherte personenbezogene Daten (Push-Endpoints); in README, Datenschutz und bei „Konto löschen“ ergänzen.
- Zustellung ist „best effort“: Push-Dienste garantieren keine Zustellung, Geräte im Energiesparmodus verzögern.
  Markierung und iCal bleiben die verlässlichen Wege.
- Testbar per Unit-Test (Filter, Fan-out, Aufräumen bei 410) und von Hand auf echten Geräten; im Headless-Browser kaum.
- Verschiebt ein Admin einen Termin und sagt ihn im selben Schritt ab, entsteht ein neues Item (ADR 0003) und es geht
  keine Nachricht raus.
