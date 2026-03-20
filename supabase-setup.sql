-- Tessera / Supabase setup
-- Run this SQL in Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.tiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  keywords text[] not null default '{}',
  pinned boolean not null default false,
  image_path text not null,
  image_type text not null default 'image/png',
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tiles_user_id_idx on public.tiles(user_id);
create index if not exists tiles_user_sort_idx on public.tiles(user_id, pinned desc, updated_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tiles_set_updated_at on public.tiles;
create trigger tiles_set_updated_at
before update on public.tiles
for each row execute procedure public.set_updated_at();

alter table public.tiles enable row level security;

drop policy if exists "tiles_select_own" on public.tiles;
create policy "tiles_select_own"
on public.tiles
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "tiles_insert_own" on public.tiles;
create policy "tiles_insert_own"
on public.tiles
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "tiles_update_own" on public.tiles;
create policy "tiles_update_own"
on public.tiles
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "tiles_delete_own" on public.tiles;
create policy "tiles_delete_own"
on public.tiles
for delete
to authenticated
using (auth.uid() = user_id);

insert into storage.buckets (id, name, public)
values ('tile-images', 'tile-images', false)
on conflict (id) do nothing;

drop policy if exists "storage_select_own" on storage.objects;
create policy "storage_select_own"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'tile-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "storage_insert_own" on storage.objects;
create policy "storage_insert_own"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'tile-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "storage_update_own" on storage.objects;
create policy "storage_update_own"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'tile-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'tile-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "storage_delete_own" on storage.objects;
create policy "storage_delete_own"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'tile-images'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);
