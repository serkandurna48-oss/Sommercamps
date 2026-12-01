-- Eigene Website je Anbieter: Konsole und oeffentliche Buchungsseite verlinken
-- darauf (z. B. https://campspilot.vercel.app/knallgas oder eine eigene Domain).
--   NULL = kein Link (bisheriges Verhalten).
--   Sonst nur https://, ohne Leerraum, hoechstens 500 Zeichen.
-- Additiv: neue, nullable Spalte ohne Default-Aenderung; alter Code laeuft weiter.
-- Idempotent: IF NOT EXISTS / Constraint erst droppen.

set lock_timeout = '5s';

alter table public.organizations
    add column if not exists website_url text null;

alter table public.organizations drop constraint if exists chk_organizations_website_url;
alter table public.organizations add constraint chk_organizations_website_url
    check (
        website_url is null
        or (website_url ~ '^https://[^[:space:]]+$' and char_length(website_url) <= 500)
    );
