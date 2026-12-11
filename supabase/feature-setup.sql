-- Arpit Communication: appointments, reviews and announcements
-- Run once in Supabase Dashboard > SQL Editor. Existing orders/documents tables are unchanged.

create or replace function public.is_arpit_admin()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() -> 'https://arpit-communication.app/roles', '[]'::jsonb) ? 'admin';
$$;

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  auth0_sub text not null,
  customer_name text not null,
  mobile text not null,
  service_name text not null,
  preferred_date date not null,
  preferred_time text not null,
  notes text not null default '',
  status text not null default 'requested'
    check (status in ('requested','confirmed','completed','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  auth0_sub text,
  customer_name text not null,
  rating integer not null check (rating between 1 and 5),
  message text not null,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

-- Existing reviews tables may have been created with auth0_sub NOT NULL.
-- Anonymous review submissions store NULL here, so make the column nullable on upgrades too.
alter table public.reviews alter column auth0_sub drop not null;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.appointments enable row level security;
alter table public.reviews enable row level security;
alter table public.announcements enable row level security;

drop policy if exists "Customers create own appointments" on public.appointments;
create policy "Customers create own appointments" on public.appointments
  for insert to authenticated
  with check ((auth.jwt() ->> 'sub') = auth0_sub);

drop policy if exists "Customers and admins read appointments" on public.appointments;
create policy "Customers and admins read appointments" on public.appointments
  for select to authenticated
  using ((auth.jwt() ->> 'sub') = auth0_sub or public.is_arpit_admin());

drop policy if exists "Admins update appointments" on public.appointments;
create policy "Admins update appointments" on public.appointments
  for update to authenticated
  using (public.is_arpit_admin())
  with check (public.is_arpit_admin());

drop policy if exists "Public read approved reviews" on public.reviews;
create policy "Public read approved reviews" on public.reviews
  for select to anon, authenticated
  using (approved = true or (((auth.jwt() ->> 'sub') = auth0_sub or public.is_arpit_admin())));

drop policy if exists "Customers submit own reviews" on public.reviews;
drop policy if exists "Anyone can submit reviews" on public.reviews;
create policy "Anyone can submit reviews" on public.reviews
  for insert to anon, authenticated
  with check (auth0_sub is null and approved = false);

drop policy if exists "Admins moderate reviews" on public.reviews;
create policy "Admins moderate reviews" on public.reviews
  for update to authenticated
  using (public.is_arpit_admin())
  with check (public.is_arpit_admin());

drop policy if exists "Public read active announcements" on public.announcements;
create policy "Public read active announcements" on public.announcements
  for select to anon, authenticated
  using (active = true or (public.is_arpit_admin()));

drop policy if exists "Admins manage announcements" on public.announcements;
create policy "Admins manage announcements" on public.announcements
  for all to authenticated
  using (public.is_arpit_admin())
  with check (public.is_arpit_admin());

grant select, insert, update on public.appointments to authenticated;
grant select, insert, update on public.reviews to anon, authenticated;
grant select, insert, update, delete on public.announcements to anon, authenticated;
