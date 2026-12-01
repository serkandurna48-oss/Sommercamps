-- L1 Selbstbucher: wer bucht bei diesem Anbieter?
--   guardian = Eltern buchen fuer ihr Kind (bisheriges Verhalten, Default)
--   self     = Teilnehmende buchen selbst (Erwachsene); das Backend setzt dann
--              parent_first_name/parent_last_name = Teilnehmername.
-- Nur Schema, keine Datenaenderung an bestehenden Zeilen (Default guardian).
-- Idempotent: IF NOT EXISTS / Constraint erst droppen.

set lock_timeout = '5s';

alter table public.organizations
    add column if not exists participant_mode text not null default 'guardian';

alter table public.organizations drop constraint if exists chk_organizations_participant_mode;
alter table public.organizations add constraint chk_organizations_participant_mode
    check (participant_mode in ('guardian', 'self'));
