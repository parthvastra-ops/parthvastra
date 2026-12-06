create table public.stores (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  logo_url text check (logo_url ~ '^https?://'),
  address text,
  google_review_url text check (google_review_url ~ '^https?://'),
  stamps_required int not null default 5 check (stamps_required > 0)
);

create table public.store_staff (
  user_id uuid references auth.users on delete cascade,
  store_id uuid references public.stores on delete cascade,
  primary key (user_id, store_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users on delete cascade,
  store_id uuid not null references public.stores,
  code text not null check (code ~ '^[0-9]{6}$'),
  name text not null,
  email text not null,
  created_at timestamptz not null default now(),
  unique (store_id, code),
  unique (user_id, store_id)
);

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null unique references public.customers on delete cascade,
  stamps int not null default 0 check (stamps >= 0),
  gift_ready boolean not null default false,
  cycle int not null default 1 check (cycle > 0)
);

create table public.stamp_events (
  id bigint generated always as identity primary key,
  card_id uuid not null references public.cards on delete cascade,
  type text not null check (type in ('stamp','redeem','undo')),
  created_by uuid not null,
  cycle int not null,
  created_at timestamptz not null default now()
);
create index stamp_events_card_cycle_idx on public.stamp_events (card_id, cycle, id);

create table public.idempotency_keys (
  key text primary key,
  card_id uuid not null references public.cards on delete cascade,
  action text not null check (action in ('stamp','redeem','undo')),
  staff_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.stores enable row level security;
alter table public.store_staff enable row level security;
alter table public.customers enable row level security;
alter table public.cards enable row level security;
alter table public.stamp_events enable row level security;
alter table public.idempotency_keys enable row level security;
revoke all on public.stores, public.store_staff, public.customers, public.cards,
  public.stamp_events, public.idempotency_keys from public, anon, authenticated;
grant select on public.stores, public.store_staff, public.customers, public.cards to service_role;

create function public.generate_customer_code(p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  candidate text;
begin
  for attempt in 1..128 loop
    candidate := lpad(floor(random() * 1000000)::int::text, 6, '0');
    if not exists (
      select 1 from public.customers where store_id = p_store_id and code = candidate
    ) then
      return candidate;
    end if;
  end loop;
  raise exception using errcode = 'P0001', message = 'codes_unavailable';
end;
$$;

create function public.join_customer(p_store_id uuid, p_user_id uuid, p_name text, p_email text)
returns public.customers language plpgsql security definer set search_path = '' as $$
declare
  customer public.customers;
  conflicting_constraint text;
begin
  -- A Google account gets one card, as enforced by customers.user_id.
  perform pg_advisory_xact_lock(hashtextextended('customer:' || p_user_id::text, 0));
  select * into customer from public.customers where user_id = p_user_id;
  if found then
    if customer.store_id <> p_store_id then
      raise exception using errcode = 'P0001', message = 'customer_other_store';
    end if;
    return customer;
  end if;
  for attempt in 1..128 loop
    begin
      insert into public.customers (user_id, store_id, code, name, email)
        values (p_user_id, p_store_id, public.generate_customer_code(p_store_id), p_name, p_email)
        returning * into customer;
      insert into public.cards (customer_id) values (customer.id);
      return customer;
    exception when unique_violation then
      get stacked diagnostics conflicting_constraint = constraint_name;
      if conflicting_constraint <> 'customers_store_id_code_key' then
        raise;
      end if;
    end;
  end loop;
  raise exception using errcode = 'P0001', message = 'codes_unavailable';
end;
$$;

create function public.apply_card_action(
  p_card_id uuid, p_staff_id uuid, p_store_id uuid, p_action text, p_key text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  card public.cards;
  locked record;
  required int;
  customer_name text;
  event_cycle int;
  replay public.idempotency_keys;
  response jsonb;
begin
  select c as card_data, s.stamps_required, u.name into locked
  from public.cards c
  join public.customers u on u.id = c.customer_id
  join public.stores s on s.id = u.store_id
  join public.store_staff staff on staff.store_id = s.id and staff.user_id = p_staff_id
  where c.id = p_card_id and (p_store_id is null or s.id = p_store_id)
  for update of c;

  if not found then
    raise exception using errcode = 'P0001', message = 'card_not_found';
  end if;
  card := locked.card_data;
  required := locked.stamps_required;
  customer_name := locked.name;

  if p_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('mutation:' || p_key, 0));
    select * into replay from public.idempotency_keys where key = p_key;
    if found then
      if (replay.card_id, replay.action, replay.staff_id) is distinct from
         (p_card_id, p_action, p_staff_id) then
        raise exception using errcode = 'P0001', message = 'idempotency_conflict';
      end if;
      return replay.result;
    end if;
  end if;

  event_cycle := card.cycle;
  case p_action
    when 'stamp' then
      if card.gift_ready then
        raise exception using errcode = 'P0001', message = 'gift_already_ready';
      end if;
      update public.cards set stamps = stamps + 1, gift_ready = stamps + 1 >= required
        where id = card.id returning * into card;
    when 'undo' then
      if card.stamps = 0 then
        raise exception using errcode = 'P0001', message = 'no_stamps';
      end if;
      update public.cards set stamps = stamps - 1, gift_ready = false
        where id = card.id returning * into card;
    when 'redeem' then
      if not card.gift_ready then
        raise exception using errcode = 'P0001', message = 'gift_not_ready';
      end if;
      update public.cards set stamps = 0, gift_ready = false, cycle = cycle + 1
        where id = card.id returning * into card;
    else
      raise exception using errcode = '22023', message = 'invalid_action';
  end case;

  insert into public.stamp_events (card_id, type, created_by, cycle)
    values (card.id, p_action, p_staff_id, event_cycle);
  response := jsonb_build_object('card_id', card.id, 'customer_name', customer_name,
    'stamps', card.stamps, 'stamps_required', required, 'gift_ready', card.gift_ready,
    'cycle', card.cycle);
  if p_key is not null then
    insert into public.idempotency_keys (key, card_id, action, staff_id, result)
      values (p_key, card.id, p_action, p_staff_id, response);
  end if;
  return response;
end;
$$;

create function public.add_stamp(p_card_id uuid, p_staff_id uuid, p_store_id uuid default null, p_key text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select public.apply_card_action(p_card_id, p_staff_id, p_store_id, 'stamp', p_key)
$$;

create function public.undo_stamp(p_card_id uuid, p_staff_id uuid, p_store_id uuid default null, p_key text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select public.apply_card_action(p_card_id, p_staff_id, p_store_id, 'undo', p_key)
$$;

create function public.redeem_gift(p_card_id uuid, p_staff_id uuid, p_store_id uuid default null, p_key text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select public.apply_card_action(p_card_id, p_staff_id, p_store_id, 'redeem', p_key)
$$;

revoke execute on function public.apply_card_action(uuid, uuid, uuid, text, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.generate_customer_code(uuid), public.join_customer(uuid, uuid, text, text),
  public.add_stamp(uuid, uuid, uuid, text), public.undo_stamp(uuid, uuid, uuid, text),
  public.redeem_gift(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.generate_customer_code(uuid), public.join_customer(uuid, uuid, text, text),
  public.add_stamp(uuid, uuid, uuid, text), public.undo_stamp(uuid, uuid, uuid, text),
  public.redeem_gift(uuid, uuid, uuid, text) to service_role;
