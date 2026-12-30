# Usability-Test: Auswertung

Zusammenfassung der drei Tests (P1 bis P3). Die Zahlen und Befunde fließen in den README-Abschnitt User Experience
(#26, #32).

**Zeitraum:** 29.–30.12.2026 · **Umgebung:** dev · **Geräte:** Samsung Galaxy S24 (Android 15, Samsung-Browser),
iPhone 16 und iPhone 17 Pro (iOS 27.2.1, Safari)

## Erfolgsquote und Aufwand je Aufgabe

✓ gelöst · H mit Hilfe. In Klammern Zeit und SEQ (1 = sehr schwer … 7 = sehr leicht).

| Nr. | Aufgabe | P1 | P2 | P3 | gelöst ohne Hilfe | Ø SEQ |
|---|---|---|---|---|---|---|
| A1 | Nächste Veranstaltung heute | ✓ (90 s, 6) | ✓ (20 s, 7) | ✓ (15 s, 6) | 3/3 | 6,3 |
| A2 | Labor in dieser Woche | ✓ (45 s, 7) | ✓ (20 s, 7) | ✓ (60 s, 5) | 3/3 | 6,3 |
| A3 | Ausfall finden | ✓ (10 s, 7) | ✓ (20 s, 7) | ✓ (10 s, 7) | 3/3 | 7,0 |
| A4 | Raumänderung finden | ✓ (10 s, 7) | ✓ (25 s, 7) | ✓ (20 s, 5) | 3/3 | 6,3 |
| A5 | Kurs abonnieren | ✓ (40 s, 7) | ✓ (30 s, 6) | ✓ (20 s, 7) | 3/3 | 6,7 |
| A6 | Kurs abbestellen | ✓ (10 s, 7) | ✓ (30 s, 7) | ✓ (20 s, 7) | 3/3 | 7,0 |
| A7 | Kalender-Link | ✓ (60 s, 6) | ✓ (20 s, 7) | ✓ (20 s, 7) | 3/3 | 6,7 |
| A8 | Homescreen | ✓ (60 s, 5) | ✓ (60 s, 4) | H (120 s, 3) | 2/3 | 4,0 |
| A9 | Konto löschen finden | ✓ (10 s, 7) | ✓ (10 s, 7) | ✓ (10 s, 7) | 3/3 | 7,0 |

Ohne Hilfe gelöst: 26 von 27 Aufgaben. Die optionalen Dozenten-Aufgaben (Termin absagen, Absage zurücknehmen, Raum
ändern) haben alle gelöst, denen sie gestellt wurden.

Im Protokoll P3 waren die Beschriftungen von A4 und A5 vertauscht; sie sind nach der beschriebenen Beobachtung
korrigiert.

## SUS

| | P1 | P2 | P3 | Mittel |
|---|---|---|---|---|
| SUS-Wert | 87,5 | 97,5 | 95,0 | 93,3 |

Alle drei Werte liegen über 80 („gut“). Bei drei Personen aus demselben Studiengang ist das eine Tendenz, kein Beleg.

## Befunde

Schweregrad: 3 kritisch · 2 mittel · 1 leicht. Wo das Protokoll keinen nennt, ist er aus der Beobachtung abgeleitet.

| Nr. | Befund | Betroffen | Schweregrad | Vorschlag | Issue / PR | Status |
|---|---|---|---|---|---|---|
| B1 | Weg zum Homescreen ist unklar, alle suchten zuerst in der App | P1, P2, P3 | 3 | Anleitung für iOS und Android unter „Konto“, dazu ein ausblendbarer Hinweis nach dem Login | #85, PR #99 | umgesetzt, auf iPhone und Android geprüft |
| B2 | Beim Herunterscrollen sprang der Plan eine Woche zurück. Wahrscheinliche Ursache: Die Wischgeste in `PlanPage.tsx` wertet nur die waagerechte Bewegung aus, schräges Scrollen zählt als Wischen | P1 | 2 | Nur wischen, wenn die Bewegung klar waagerecht ist | #86, PR #99 | umgesetzt, auf iPhone und Android geprüft |
| B3 | „In Kalender öffnen“ funktioniert auf dem Samsung nicht, auf dem iPhone schon | P1 | 2 | Auf Android ausblenden und den Weg über „Link kopieren“ erklären | #87, PR #99 | umgesetzt, auf iPhone und Android geprüft |
| B4 | Nächster Termin ist nicht direkt sichtbar, wenn heute keiner ist; Blättern nötig | P1, P2, P3 | 2 | An freien Tagen den nächsten Termin mit Sprung dorthin zeigen | #88, PR #99, PR #100 | umgesetzt, auf iPhone und Android geprüft, Darstellung danach angepasst |
| B5 | Aus der Kurssuche geht nicht hervor, wann ein Kurs stattfindet | P3 | 2 | Kurs antippen zeigt seine Termine | #89, PR #99 | umgesetzt, auf iPhone und Android geprüft |
| B6 | Raumänderung fällt weniger auf als ein Ausfall | P2, P3 | 1 | Gelb hinterlegen, Symbol und Text bleiben | #90, PR #99 | umgesetzt, im Browser geprüft |
| B7 | Bei abgesagten Terminen fehlt der Raum | P1 | 1 | Raum durchgestrichen anzeigen | #91, PR #99 | umgesetzt, im Browser geprüft |
| B8 | Aktiver Tab in der unteren Leiste ist zu schwach markiert | P1 | 1 | Farbe oder Hintergrund für den aktiven Tab | #92, PR #99 | umgesetzt, im Browser geprüft |
| B9 | „Neuer Raum“ und Textfeld stehen zu dicht beieinander | P2 | 1 | Abstand vergrößern | #93, PR #99 | umgesetzt, im Browser geprüft |
| B10 | Keine Übersicht aller Termine unabhängig vom Datum, SPLAN hat dafür einen Umschalter | P2 | 1 | Dritte Ansicht „Übersicht“ neben Tag und Woche: Termine nach Wochentag, seltene als Einzeltermine | #94 | umgesetzt, im Browser geprüft |

## Vorschläge aus dem Team

| Vorschlag | Stand im Code | Aufwand | Empfehlung |
|---|---|---|---|
| HHN-Blau (#95) | Farben sind zentrale Variablen in `index.css`; Kontrast hell und dunkel prüfen | klein | vor der Abgabe, vor den Screenshots (#32), löst B8 mit |
| Suche über alle Semester (#96) | Sucht nur im gewählten Semester. Die Dateien aller Semester lassen sich im Client laden, kein Backend nötig | klein | vor der Abgabe, zusammen mit B5 |
| Dark Mode manuell einstellen (#97) | Folgt nur dem System | klein | vor der Abgabe |
| Kalenderauswahl (#98) | Nur Blättern und „Heute“ | klein als Datumsauswahl zum Springen, groß als Monatsansicht | Datumsauswahl vor der Abgabe |
| Deutsches Datumsformat | Anzeige ist überall deutsch. Nur die Eingabefelder unter „Verwaltung“ richten sich nach der Browsersprache | klein | niedrige Priorität, betrifft nur Admins mit anderssprachigem Browser |
| Dozent beim Anlegen eines Kurses hinzufügen | Gibt es schon, aber nur über die E-Mail-Suche und mit Anzeigename von Hand | klein | klären, was genau fehlt; vermutlich ist die Funktion nur schwer zu erkennen |
| Kurs für neues Semester wiederholen | Neue Terminreihe im bestehenden Kurs geht schon; alte Termine muss man einzeln löschen, alte Abos bleiben | mittel | nach der Abgabe; erst entscheiden, was mit den Abos passiert |
| Benachrichtigung bei Ausfall (#36) | Web-Push nach ADR 0014 (#36), Schalter unter Konto | groß | umgesetzt; auf echten Geräten noch prüfen |

## Fazit

Die Kernaufgaben (Plan lesen, Ausfall finden, Kurse abonnieren) haben alle ohne Hilfe gelöst, und Ausfälle fielen
sofort auf. Die größte Hürde ist der Homescreen (B1). B1 bis B9 sind in PR #99
umgesetzt, B1 bis B5 danach auf iPhone und Android geprüft. Dabei fiel auf, dass der Hinweis auf den nächsten Termin (B4)
wie ein Termin von heute wirkte; das behebt PR #100. B10 kam danach als Ansicht „Übersicht“ dazu (#94).
