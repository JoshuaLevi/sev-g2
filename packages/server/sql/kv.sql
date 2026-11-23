-- Key-value tables for the Heads Up apps (tokens, pairings, consent, alerts).
-- Run once in the Supabase SQL editor. One table per app, so all three apps can share one
-- Supabase project without their keys colliding; each app sets SUPABASE_KV_TABLE to its table.
-- Only the server (service role key) reads them: row level security is on and there are no
-- policies, so the anon key sees nothing. New Supabase projects no longer grant table access
-- to the API roles by themselves, hence the explicit grant.
create table if not exists public.kv_work (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.kv_risk (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.kv_odds (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.kv_work enable row level security;
alter table public.kv_risk enable row level security;
alter table public.kv_odds enable row level security;
grant select, insert, update, delete on table public.kv_work, public.kv_risk, public.kv_odds to service_role;
