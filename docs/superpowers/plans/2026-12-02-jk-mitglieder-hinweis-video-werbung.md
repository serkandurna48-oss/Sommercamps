# JK: Hinweis „Nur für Mitglieder“ und Video-Werbung – Umsetzungsplan

**Ziel:** Hinweis „Nur für Mitglieder“ am JK-Einzeltraining und Video-Kachel als Werbung mit „Vormerken lassen“.
**Spec:** `docs/superpowers/specs/2026-12-02-jk-mitglieder-hinweis-video-werbung-design.md`
**Zielumgebung:** lokal, Mock-API mit erfundenen Daten. Kein Backend, keine Migration, kein Push.
**Technik:** Next.js (frontend), vitest, statische Vereinsdaten in `frontend/app/pilot/[org]/clubAssets.ts`.

## Prüfschwerpunkte

- Andere Vereine und nicht hinterlegte Angebote zeigen keinen Hinweis (auch bei gleichem Slug in einem anderen Verein).
- Kontaktadresse leer, mit Leerzeichen oder mit zusätzlichen Mail-Kopfzeilen (`?cc=`): kein Link, „Bald verfügbar“ bleibt.
- Video-Kachel ohne `cta` verhält sich wie bisher.
- Kein Preis im JK-Videotext.
- Anrede „Sie“ in allen neuen Texten.

## Aufgabe 1: Hinweis „Nur für Mitglieder“

- [x] Tests: `frontend/app/pilot/[org]/membersOnly.test.tsx` (Zuordnung, Karte, anderer Verein), `training/training.test.tsx` (Liste, Angebotsseite, ohne Hinterlegung)
- [x] `clubAssets.ts`: `membersOnlyOffers`, `isMembersOnlyOffer`, `MEMBERS_ONLY_LABEL`; JK: `['fussball-einzeltraining']`
- [x] `ParentFlow.tsx`, `training/page.tsx`, `training/TrainingOfferFlow.tsx`: Hinweis mit `data-testid="offer-members-only"`

## Aufgabe 2: Video-Kachel als Werbung

- [x] Tests: `frontend/app/pilot/[org]/clubExtras.test.tsx` (mailto mit Betreff, Betreff aus Titel, Rückfall ohne brauchbare Adresse, JK-Texte ohne Preis)
- [x] `ClubExtras.tsx`: `contactMailHref(email, subject)`, Prop `contactEmail`, Kachel als Link bei `cta` + Adresse
- [x] `clubAssets.ts`: JK-Texte; `ParentFlow.tsx` reicht `org.contact_email` durch

## Abschluss

- [x] `npm test`, `npx tsc --noEmit`, `npx eslint` in `frontend`
- [x] Ansicht lokal gegen Mock-API, 1440×900 und 390×844
- [x] Unabhängiger Review (kein Blocker; Testlücken und ausgegrautes Foto der Link-Kachel nachgezogen)
- [ ] Serkan: Einzeltraining in der Prod-Verwaltung auf 100 € (beide Preise), Athletiktraining archivieren
