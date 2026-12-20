-- Alertes Telegram : à exécuter une fois dans Supabase > SQL Editor (idempotent, additif)
-- Résumé chiffré par utilisateur et par espace (le serveur ne voit que du chiffré)
create table if not exists public.alert_digests (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  space text not null check (char_length(space) <= 64),
  box jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, space)
);
alter table public.alert_digests enable row level security;
drop policy if exists ad_sel on public.alert_digests;
drop policy if exists ad_ins on public.alert_digests;
drop policy if exists ad_upd on public.alert_digests;
drop policy if exists ad_del on public.alert_digests;
create policy ad_sel on public.alert_digests for select using (user_id = auth.uid());
create policy ad_ins on public.alert_digests for insert with check (user_id = auth.uid());
create policy ad_upd on public.alert_digests for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ad_del on public.alert_digests for delete using (user_id = auth.uid());
grant select, insert, update, delete on public.alert_digests to authenticated;
grant all on public.alert_digests to service_role;
revoke all on public.alert_digests from anon;

-- Mémoire du robot (alertes déjà envoyées) : accessible uniquement avec la clé service
create table if not exists public.alert_state (
  k text primary key,
  v jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.alert_state enable row level security;
revoke all on public.alert_state from anon, authenticated;
grant all on public.alert_state to service_role;
