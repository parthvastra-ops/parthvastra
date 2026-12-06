-- Applied atomically by the migration runner.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

do $hardening$
declare
  owner_role text;
  routine record;
  view_record record;
  client_policy record;
begin
  for owner_role in
    select distinct roles.rolname
    from pg_roles roles
    where roles.rolname in (current_user, 'postgres', 'supabase_admin')
      and pg_has_role(current_user, roles.oid, 'USAGE')
  loop
    -- Per-schema revokes cannot override PostgreSQL's global PUBLIC EXECUTE default.
    execute format('alter default privileges for role %I revoke execute on functions from public, anon, authenticated', owner_role);
    execute format('alter default privileges for role %I in schema public revoke execute on functions from public, anon, authenticated', owner_role);
    execute format('alter default privileges for role %I revoke all on tables from public, anon, authenticated', owner_role);
    execute format('alter default privileges for role %I revoke all on sequences from public, anon, authenticated', owner_role);
    execute format('alter default privileges for role %I in schema public revoke all on tables from public, anon, authenticated', owner_role);
    execute format('alter default privileges for role %I in schema public revoke all on sequences from public, anon, authenticated', owner_role);
  end loop;

  for routine in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
  loop
    execute format('alter routine %s set search_path = public, pg_temp', routine.signature);
  end loop;

  for view_record in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
  loop
    execute format('alter view public.%I set (security_invoker = true)', view_record.relname);
  end loop;

  for client_policy in
    select p.polname, c.relname
    from pg_policy p join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and (
      0 = any(p.polroles) or exists (
        select 1 from pg_roles grantee cross join pg_roles client
        where grantee.oid = any(p.polroles) and client.rolname in ('anon', 'authenticated')
          and pg_has_role(client.oid, grantee.oid, 'MEMBER')
      )
    )
  loop
    execute format('drop policy %I on public.%I', client_policy.polname, client_policy.relname);
  end loop;
end
$hardening$;

alter table public.stores enable row level security, force row level security;
alter table public.store_staff enable row level security, force row level security;
alter table public.customers enable row level security, force row level security;
alter table public.cards enable row level security, force row level security;
alter table public.stamp_events enable row level security, force row level security;
alter table public.idempotency_keys enable row level security, force row level security;
