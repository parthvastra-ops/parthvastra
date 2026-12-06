insert into public.stores (slug, name)
values ('parth-fashion', 'Parth Fashion')
on conflict (slug) do nothing;
