# 0008: Eine Lambda pro Domäne mit eigener IAM-Rolle

- Status: akzeptiert
- Datum: 2026-10-23

## Kontext

Least Privilege soll nachweisbar sein, ohne in 20+ Funktionen und Rollen Terraform-Boilerplate zu ertrinken.

## Optionen

1. Ein Lambdalith: einfach, aber eine Rolle mit allen Rechten
2. Eine Lambda pro Endpunkt: maximal granular, sehr viel Terraform
3. Eine Lambda pro Rolle/Domäne

## Entscheidung

Option 3:

| Lambda | Routen | Rechte |
|---|---|---|
| `catalog` | keine, DynamoDB-Stream-Trigger, schreibt `/catalog/*` (ADR 0013) | DynamoDB Query/GetItem, Stream lesen, `s3:PutObject/DeleteObject` auf `catalog/*` |
| `student` | `/me*` (Abos, iCal-Token, Account löschen) | DynamoDB Read/Write auf eigene Items, `cognito-idp:AdminDeleteUser`, `ssm:GetParameter` auf den Signaturschlüssel (ADR 0013) |
| `lecturer` | `GET /lecturer/courses`, `PATCH /lecturer/courses/{id}/sessions/{id}` | DynamoDB Query (GSI2)/GetItem/UpdateItem |
| `admin` | `/admin/*` | DynamoDB CRUD, `cognito-idp:ListUsers/AdminListGroupsForUser/AdminAddUserToGroup/AdminRemoveUserFromGroup` |
| `ical` | `GET /ical/{token}` | DynamoDB GetItem/Query |
| `pre-signup` | Cognito-Trigger | keine |
| `health` | `GET /health` (öffentlich, Smoke-Test der CI) | keine |

Alle Rechte auf die konkreten ARNs (Tabelle, User Pool) beschränkt. Vollständige Routen: `docs/api.yaml`, vollständige
Rechte: README, Abschnitt Security.

## Konsequenzen

- Überschaubar in Terraform (ein Modul, Map über Funktionen).
- „Nur eigene Items“ lässt sich bei DynamoDB per IAM nur mit Identity-Pool-Credentials erzwingen; wir prüfen es im Code.
