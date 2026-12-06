\getenv slug STORE_SLUG
\getenv name STORE_NAME
\getenv logo STORE_LOGO_URL
\getenv address STORE_ADDRESS
\getenv review STORE_GOOGLE_REVIEW_URL
\getenv required STORE_STAMPS_REQUIRED
\getenv phone OWNER_PHONE
\getenv email OWNER_EMAIL

begin;
insert into public.stores (slug, name, logo_url, address, google_review_url, stamps_required)
values (:'slug', :'name', nullif(:'logo', ''), nullif(:'address', ''), nullif(:'review', ''), :'required')
on conflict (slug) do update set name = excluded.name, logo_url = excluded.logo_url,
  address = excluded.address, google_review_url = excluded.google_review_url,
  stamps_required = excluded.stamps_required
returning id as store_id \gset

select (:'phone' <> '' or :'email' <> '') as register_owner \gset
\if :register_owner
  create temporary table matched_owner on commit drop as
    select id from auth.users
    where (:'phone' <> '' and phone in (:'phone', ltrim(:'phone', '+')))
       or (:'email' <> '' and lower(email) = lower(:'email'));
  do $$
  begin
    if (select count(*) from matched_owner) <> 1 then
      raise exception 'Expected one matching auth user. Pre-create the owner in Supabase Auth, then run the seed again.';
    end if;
  end;
  $$;
  insert into public.store_staff (user_id, store_id)
    select id, :'store_id'::uuid from matched_owner
    on conflict (user_id, store_id) do nothing;
\endif
commit;
