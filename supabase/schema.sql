begin;
create table if not exists public.budget_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{"transactions":[],"assets":[]}'::jsonb,
  revision bigint not null default 0 check (revision >= 0),
  constraint budget_payload_shape check (
    jsonb_typeof(payload) = 'object'
    and payload ? 'transactions' and payload ? 'assets'
    and jsonb_typeof(payload->'transactions') = 'array'
    and jsonb_typeof(payload->'assets') = 'array'
  )
);
alter table public.budget_state enable row level security;
revoke all on public.budget_state from public, anon, authenticated;
grant select, insert, update on public.budget_state to authenticated;
drop policy if exists budget_read_own on public.budget_state;
create policy budget_read_own on public.budget_state for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists budget_insert_own on public.budget_state;
create policy budget_insert_own on public.budget_state for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists budget_update_own on public.budget_state;
create policy budget_update_own on public.budget_state for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
commit;
