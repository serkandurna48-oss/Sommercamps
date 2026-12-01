# Plan: Selbstbucher (L1) und Trainingsplan (L2)

Stand 01.12.2026. Anlass: Pilotkunde Personal Trainer (Knallgas Coaching). Seine Kunden sind Erwachsene, die sich selbst buchen; er braucht Trainingspläne in der Akte.
Zielumgebung: nur lokal. Lokale Test-DB `REVIEW_POSTGRES_PORT=55443`, Backend-Venv `/home/claude/venv-saas`. Kein Push, keine Staging- oder Prod-Migration.
Risikostufe: R2 (Personendaten, Schema, Mandantentrennung). Skipped Tests = nicht geprüft.

Baseline auf `origin/demo/jan @ 1ff3105`: Backend 2275 passed (mit lokaler Postgres), Frontend 2027 passed.

## L1 Selbstbucher

Ziel: Ein Anbieter kann einstellen, dass Teilnehmer sich selbst buchen. Dann gibt es im Buchungsformular keinen Elternteil, und Texte sprechen den Teilnehmer an.

### Datenmodell
- Migration `supabase/migrations/20261201100000_participant_mode.sql`: `organizations.participant_mode text not null default 'guardian'`, Check `participant_mode in ('guardian','self')`, `set lock_timeout = '5s'`, idempotent (`if not exists`, Constraint erst droppen).
- Keine Änderung an `camp_registrations`. Im Modus `self` sind Teilnehmer und Buchender dieselbe Person: `parent_first_name/last_name` werden serverseitig aus `child_first_name/last_name` gesetzt.

### Backend (`backend_saas`)
1. `_ORGANIZATION_FIELDS`, Insert in `repositories/organizations.py`: `participant_mode` aufnehmen.
2. `admin_schemas.py`: `OrganizationCreate.participant_mode: Literal['guardian','self'] = 'guardian'`; `OrganizationUpdate.participant_mode: Optional[Literal[...]]`; Ausgabe-Schemas um `participant_mode` ergänzen.
3. `schemas.py`: `OrganizationPublic.participant_mode: Literal['guardian','self'] = 'guardian'` (öffentlich nötig, damit das Formular den Modus kennt).
4. `routers/registrations.py` `create_registration`: bei `participant_mode == 'self'` Elternnamen mit Teilnehmernamen überschreiben, bevor gespeichert wird. Sonst unverändert.
5. `notifications/templates.py`: Elternseitige Sätze mit „Ihr Kind“ (Erinnerung Z. ~283, Wartelisten-Abmeldung Z. ~343) und die Admin-Mail (Z. ~316) bekommen eine Variante für `self` ohne „Kind“. Modus wird vom Aufrufer übergeben; Standard bleibt `guardian`.
6. Tests (TDD): Schema-Default und Validierung (`guardian`/`self`, Unsinn → 422), PATCH setzt den Modus, Public-Endpoint liefert ihn, Registrierung im Modus `self` speichert Elternnamen = Teilnehmernamen, im Modus `guardian` unverändert, Mail-Texte je Modus. Postgres-Test: Migration läuft, Check-Constraint lehnt anderen Wert ab.

### Frontend (`frontend`)
1. Typen: `participant_mode` in den Organisations-Typen (public und admin).
2. `RegistrationFormScreen.tsx`: Wenn `participant_mode === 'self'`:
   - Abschnitt 1 heißt „Ihre Angaben“, Felder Vorname, Nachname, Geburtsdatum (autocomplete ohne `section-child`).
   - Abschnitt 2 zeigt nur E-Mail und Telefon, kein Feld „Name Elternteil“; beim Absenden werden `parent_first_name/last_name` aus den Teilnehmernamen gesetzt; die Validierung von `parentName` entfällt.
   - Texte ohne „Kind“: Notfallnummer-Hinweis, Altershinweis („für Teilnehmende von X bis Y Jahren“), Fallback „Ihr Kind“ → Vorname bzw. „Sie“.
   - Geschwister-Anmeldung („weiteres Kind“) im Modus `self` ausblenden.
3. `DoneScreen` und weitere Texte im öffentlichen Ablauf, die „Kind“ sagen: Variante für `self`.
4. Admin: Einstellung „Wer bucht?“ mit zwei Optionen („Eltern buchen für ihr Kind“ / „Teilnehmer buchen selbst (Erwachsene)“) im bestehenden Konfigurationsformular (`components/saas/config/OrganizationConfigForm.tsx`), gespeichert über den bestehenden PATCH.
5. Tests: Formular im Modus `self` (keine Elternfelder, Payload mit gleichen Namen, keine „Kind“-Texte), Modus `guardian` unverändert, Admin-Schalter sendet den Wert.

## L2 Trainingsplan in der Akte

Ziel: Der Admin kann je Spieler/Athlet Trainingspläne anlegen, ändern und löschen. Ein Plan hat Tage, ein Tag hat Übungen.

### Datenmodell
- Migration `supabase/migrations/20261201110000_player_training_plans.sql`, Muster wie `player_goals` (FK `(player_id, organization_id)`, RLS an, `revoke all ... from anon, authenticated`, Trigger `set_updated_at`):
  - `id uuid pk`, `organization_id`, `player_id`, `title text not null` (≤ 200, nicht leer), `starts_on date null`, `notes text null` (≤ 4000), `days jsonb not null default '[]'` (Check: `jsonb_typeof(days) = 'array'` und `octet_length(days::text) <= 200000`), `created_at`, `updated_at`.
  - Index `(organization_id, player_id, created_at desc)`.

### Backend
1. `repositories/players.py`: `_PLAN_FIELDS = {"title", "starts_on", "notes", "days"}`; Validierung `days`: Liste mit höchstens 14 Tagen; Tag `{name (1–80), exercises}`; höchstens 30 Übungen je Tag; Übung `{name (1–120), sets (int 1–20 oder null), reps (≤ 30), load (≤ 30), rest (≤ 30), note (≤ 300)}`; unbekannte Schlüssel → Validierungsfehler mit Feldname `days`, nie mit Wert. Speichern als `psycopg2.extras.Json`. CRUD über `_insert/_update/_get/_delete`; `list_plans` neueste zuerst.
2. `delete_player`: Pläne mitlöschen, Anzahl in `counts["training_plans"]`.
3. `routers/players.py`: `PlanOut`; `PlayerDetailOut.training_plans`; `POST/PATCH/DELETE /organizations/{slug}/players/{id}/training-plans[/{plan_id}]`; Audit-Aktionen `player_training_plan.created|updated|deleted` ohne Inhalte; Fehlerbilder wie bei Zielen (422 nur mit Feldname, 404 für fremde IDs).
4. Tests (TDD): Validierung (Grenzen, leere Namen, falsche Typen, unbekannte Schlüssel, kein Echo des Werts im Fehler), Mandantentrennung (fremde Org → 404), Löschen der Akte entfernt Pläne, Modul `players` aus → 403. Postgres-Test: Migration, Constraints, Akte löschen.

### Frontend
1. API-Client für Pläne neben den bestehenden Ziel-/Messwert-Funktionen.
2. Spielerakte (`app/pilot/[org]/(org-admin)/spieler/[playerId]`): Bereich „Trainingsplan“ mit Liste der Pläne (neuester oben, aufklappbar), Editor zum Anlegen und Bearbeiten (Titel, Start, Notiz, Tage hinzufügen/entfernen/umbenennen, Übungen hinzufügen/entfernen/verschieben mit Sätze/Wdh./Last/Pause/Notiz), Löschen mit Bestätigung im Seitenmuster der Akte (kein `window.confirm`).
3. Tests: Anzeigen, Anlegen (Payload), Bearbeiten, Validierungsfehler sichtbar, Löschen.

## Ablauf und Regeln
- TDD: erst roter Test, dann Code. Jeder Schritt lokal committen auf `wt/selbstbucher-trainingsplan`. Kein Push.
- Keine echten Personendaten, nur synthetische.
- Nach jedem Paket: `REVIEW_POSTGRES_PORT=55443 /home/claude/venv-saas/bin/python -m pytest -q -p no:cacheprovider` in `backend_saas` und `npx vitest run --configLoader native` sowie `npx tsc --noEmit` und `npx eslint` auf geänderte Dateien in `frontend`.
- Review durch ein anderes Modell, höchstens zwei Korrekturrunden.

## Rollback
- Code: Branch nicht mergen.
- Datenbank (erst relevant bei Staging/Prod, nicht Teil dieses Auftrags): `alter table organizations drop column participant_mode; drop table player_training_plans;` nach Snapshot.
