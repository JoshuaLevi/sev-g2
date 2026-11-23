-- Sev's key-value table (tokens sealed with SEV_TOKEN_KEY, pairings, sessions, incident
-- messages with a 24 h expiry). Run once in the Supabase SQL editor of the shared project.
-- Only the server (service role key) reads it: row level security is on and there are no
-- policies, so the anon key sees nothing. New Supabase projects no longer grant table access
-- to the API roles by themselves, hence the explicit grant.
create table if not exists public.kv_sev (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.kv_sev enable row level security;
grant select, insert, update, delete on table public.kv_sev to service_role;
