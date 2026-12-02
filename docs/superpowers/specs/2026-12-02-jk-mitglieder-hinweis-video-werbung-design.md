# JK: Hinweis „Nur für Mitglieder“ und Video-Kachel als Werbung – Kurz-Design (02.12.2026)

Freigabe: Serkan, 02.12.2026, 14:48 („okay passt“). Risikostufe R1 (nur Frontend, kein Backend, keine Migration).

## Anlass und Ziel

Serkans Liste für die JK-Elternseite: Einzeltraining nur für Mitglieder für 100 €, Athletiktraining raus,
Umsatzsteuer bei den Endpreisen bedenken, Werbung für die Videos.

- Eltern sehen am Einzeltraining, dass es nur für Mitglieder ist.
- Die Video-Kachel wirbt schon jetzt für den Videobereich und sammelt Interessenten, bevor der Bezahlteil gebaut wird.

## Nicht-Ziele

- Keine technische Sperre: Nichtmitglieder können weiter buchen. Die Sperre wäre Backend (Buchung, R2) und ist ausdrücklich nicht bestellt.
- Kein Preis auf der Video-Kachel, solange der Abo-Preis (30 € je Kind und Monat) nicht final ist.
- Kein neues Feld in der Verwaltung, keine Änderung für andere Vereine.
- Preise und Angebote selbst (Einzeltraining 100 €, Athletiktraining archivieren) sind Daten in der Prod-Verwaltung; das macht Serkan.

## Wege

| Weg | Was | Urteil |
|---|---|---|
| A. Liste je Verein in `clubAssets.ts` | Angebots-Slugs mit Hinweis, wie `extras` | gewählt: nur Frontend, sofort, nur JK |
| B. Feld „nur für Mitglieder“ am Angebot | Verwaltung, API, Migration | verworfen: Backend und Migration für einen Verein |
| C. Echte Buchungssperre | Prüfung bei der Buchung | verworfen: R2, ein bis zwei Tage, nicht bestellt |

## Design

1. `ClubAssets.membersOnlyOffers?: readonly string[]`, für JK `['fussball-einzeltraining']` (Slug von der Prod-Seite, 02.12.2026).
   `isMembersOnlyOffer(orgSlug, offerSlug)` und `MEMBERS_ONLY_LABEL = 'Nur für Mitglieder'`.
2. Hinweis an drei Stellen, jeweils `data-testid="offer-members-only"`:
   Trainingskarte der Vereinsseite (Marke neben „Termine folgen“), Angebotsliste `/training`, Angebotsseite (Kasten über der Stornoregel:
   „Dieses Angebot ist nur für Mitglieder von {Verein}.“).
3. Video-Kachel: `extras.video` bekommt `label`, `cta`, `mailSubject`. Mit `cta` und gültiger Kontaktadresse des Vereins ist die ganze Kachel
   ein `mailto:`-Link mit Betreff; sonst bleibt „Bald verfügbar“ ohne Link. Text für JK: „Training für zu Hause“, Knopf „Vormerken lassen“.

## Bekannte Grenzen

- Ändert jemand den Slug des Angebots in der Verwaltung, verschwindet der Hinweis still.
- Der Hinweis hält niemanden auf; bei gleichem Mitglieder- und Nichtmitgliederpreis (100 €) zahlt ein Nichtmitglied denselben Preis.
- „Vormerken lassen“ öffnet das E-Mail-Programm; ohne eingerichtetes Programm passiert nichts. Die Vormerkungen landen in JKs Postfach, nicht in CampsPilot.

## Umsatzsteuer (zur Entscheidung, kein Code)

Preise sind brutto; die Rechnung rechnet die USt je nach Steuerstatus des Vereins heraus (`backend_saas/app/invoices.py`, `split_tax`).
Bei 19 %: 100 € = 84,03 € netto + 15,97 € USt; 30 € = 25,21 € netto + 4,79 € USt. Als Kleinunternehmer bleiben 100 € bzw. 30 €.
JKs Steuerstatus und die Steuerpflicht von Training und Video-Abo klärt Jans Steuerberater.
