-- Arpit Communication: Supabase schema and security policies
-- Run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  auth0_sub text not null,
  customer_name text not null check (char_length(customer_name) between 1 and 100),
  mobile text not null check (mobile ~ '^[0-9]{10}$'),
  service_name text not null check (char_length(service_name) between 1 and 140),
  notes text not null default '' check (char_length(notes) <= 1000),
  status text not null default 'received'
    check (status in ('received','reviewing','documents_required','in_progress','completed','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_owner_created_idx on public.orders (auth0_sub, created_at desc);
create index if not exists orders_status_created_idx on public.orders (status, created_at desc);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  auth0_sub text not null,
  storage_path text not null unique,
  original_name text not null,
  content_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 8388608),
  created_at timestamptz not null default now()
);
create index if not exists documents_order_idx on public.documents(order_id);

alter table public.orders enable row level security;
alter table public.documents enable row level security;
grant select, insert on public.orders to authenticated;
grant update on public.orders to authenticated;
grant select, insert on public.documents to authenticated;

drop policy if exists "customers read own orders or admin reads all" on public.orders;
create policy "customers read own orders or admin reads all" on public.orders for select to authenticated
using (auth0_sub = (auth.jwt() ->> 'sub') or coalesce((auth.jwt() -> 'https://arpit-communication.app/roles') ? 'admin', false));

drop policy if exists "customers create own orders" on public.orders;
create policy "customers create own orders" on public.orders for insert to authenticated
with check (auth0_sub = (auth.jwt() ->> 'sub'));

drop policy if exists "admins update orders" on public.orders;
create policy "admins update orders" on public.orders for update to authenticated
using (coalesce((auth.jwt() -> 'https://arpit-communication.app/roles') ? 'admin', false))
with check (coalesce((auth.jwt() -> 'https://arpit-communication.app/roles') ? 'admin', false));

drop policy if exists "customers read own document records or admin reads all" on public.documents;
create policy "customers read own document records or admin reads all" on public.documents for select to authenticated
using (auth0_sub = (auth.jwt() ->> 'sub') or coalesce((auth.jwt() -> 'https://arpit-communication.app/roles') ? 'admin', false));

drop policy if exists "customers add document records to own orders" on public.documents;
create policy "customers add document records to own orders" on public.documents for insert to authenticated
with check (auth0_sub = (auth.jwt() ->> 'sub') and exists (
  select 1 from public.orders o where o.id = order_id and o.auth0_sub = (auth.jwt() ->> 'sub')
));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-documents','customer-documents',false,8388608,array[
  'application/pdf','image/jpeg','image/png','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
on conflict (id) do update set public=false,file_size_limit=8388608,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "customers upload to own order folder" on storage.objects;
create policy "customers upload to own order folder" on storage.objects for insert to authenticated
with check (bucket_id='customer-documents' and exists (
  select 1 from public.orders o where o.id::text=(storage.foldername(name))[1] and o.auth0_sub=(auth.jwt()->>'sub')
));

drop policy if exists "customers and admins read permitted order files" on storage.objects;
create policy "customers and admins read permitted order files" on storage.objects for select to authenticated
using (bucket_id='customer-documents' and (
  exists (select 1 from public.orders o where o.id::text=(storage.foldername(name))[1] and o.auth0_sub=(auth.jwt()->>'sub'))
  or coalesce((auth.jwt()->'https://arpit-communication.app/roles') ? 'admin',false)
));

drop policy if exists "admins delete customer order files" on storage.objects;
create policy "admins delete customer order files" on storage.objects for delete to authenticated
using (bucket_id='customer-documents' and coalesce((auth.jwt()->'https://arpit-communication.app/roles') ? 'admin',false));
