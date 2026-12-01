-- L2 Trainingsplan in der Akte: je Spieler/Athlet beliebig viele Plaene.
-- Ein Plan hat Tage, ein Tag hat Uebungen (days jsonb, Struktur und Grenzen werden im
-- Backend geprueft: backend_saas/app/repositories/players.py::_plan_days).
--
-- Datenschutz: wie die uebrigen Akte-Tabellen backend-only (RLS an, keine Policy, keine
-- Rechte fuer anon/authenticated). Zusammengesetzter FK mit organization_id (Mandanten-
-- grenze auch in der DB). Nur Schema, keine Datenaenderung.
-- Idempotent: IF NOT EXISTS / DROP ... IF EXISTS Guards.

set lock_timeout = '5s';

create table if not exists public.player_training_plans (
    id                  uuid        primary key default gen_random_uuid(),
    organization_id     uuid        not null
        references public.organizations (id) on delete restrict,
    player_id           uuid        not null,
    title               text        not null,
    starts_on           date,
    notes               text,
    days                jsonb       not null default '[]'::jsonb,
    created_at          timestamptz not null default now(),
    updated_at          timestamptz not null default now(),

    constraint player_training_plans_player_org_fk foreign key (player_id, organization_id)
        references public.players (id, organization_id) on delete restrict,
    constraint chk_player_training_plans_title check (trim(title) <> '' and char_length(title) <= 200),
    constraint chk_player_training_plans_notes check (notes is null or char_length(notes) <= 4000),
    constraint chk_player_training_plans_days check (
        jsonb_typeof(days) = 'array' and octet_length(days::text) <= 200000)
);

create index if not exists idx_player_training_plans_player
    on public.player_training_plans (organization_id, player_id, created_at desc);

drop trigger if exists set_updated_at on public.player_training_plans;
create trigger set_updated_at before update on public.player_training_plans
    for each row execute function public.set_updated_at();
alter table public.player_training_plans enable row level security;
revoke all on public.player_training_plans from anon, authenticated;
