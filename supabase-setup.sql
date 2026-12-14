-- =====================================================================
-- Настройка бесплатной базы данных и хранилища обложек в Supabase
-- Скопируйте весь этот файл, вставьте в SQL Editor и нажмите Run.
-- =====================================================================

-- 1. Таблица коллекции фильмов, сериалов и мультфильмов
create table if not exists public.media_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  type text not null default 'movie' check (type in ('movie', 'series', 'cartoon')),
  year integer check (year is null or (year >= 1880 and year <= 2100)),
  country text not null default '',
  genres text[] not null default '{}',
  status text not null default 'watched' check (status in ('watched', 'watching', 'planned', 'dropped')),
  rating integer check (rating is null or (rating >= 1 and rating <= 10)),
  poster_url text not null default '',
  summary text not null default '',
  comment text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists media_items_user_created_idx
  on public.media_items (user_id, created_at desc);

-- 2. Таблица настроек гостевой ссылки
create table if not exists public.share_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 3. Автоматическое обновление поля updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_media_items_updated_at on public.media_items;
create trigger trg_media_items_updated_at
  before update on public.media_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_share_settings_updated_at on public.share_settings;
create trigger trg_share_settings_updated_at
  before update on public.share_settings
  for each row execute function public.set_updated_at();

-- 4. Row Level Security и права доступа к таблицам (только для владельца)
alter table public.media_items enable row level security;
alter table public.share_settings enable row level security;

revoke all on public.media_items, public.share_settings from anon;
grant select, insert, update, delete on public.media_items, public.share_settings to authenticated;

drop policy if exists "Owner full access to media_items" on public.media_items;
create policy "Owner full access to media_items"
  on public.media_items
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Owner full access to share_settings" on public.share_settings;
create policy "Owner full access to share_settings"
  on public.share_settings
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 5. Функция для гостевого просмотра по токену (строго только чтение)
create or replace function public.get_shared_collection(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_enabled boolean;
  v_items jsonb;
begin
  select s.user_id, s.enabled
  into v_user_id, v_enabled
  from public.share_settings s
  where s.token = p_token
  limit 1;

  if v_user_id is null or coalesce(v_enabled, false) = false then
    return jsonb_build_object('enabled', false, 'items', '[]'::jsonb);
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'title', m.title,
        'type', m.type,
        'year', m.year,
        'country', m.country,
        'genres', m.genres,
        'status', m.status,
        'rating', m.rating,
        'poster_url', m.poster_url,
        'summary', m.summary,
        'comment', m.comment,
        'created_at', m.created_at,
        'updated_at', m.updated_at
      )
      order by m.created_at desc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.media_items m
  where m.user_id = v_user_id;

  return jsonb_build_object('enabled', true, 'items', v_items);
end;
$$;

revoke all on function public.get_shared_collection(text) from public;
grant execute on function public.get_shared_collection(text) to anon, authenticated;

-- 6. Хранилище (Storage) для загрузки своих картинок-обложек
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do update set public = true;

drop policy if exists "Public read covers" on storage.objects;
create policy "Public read covers"
  on storage.objects
  for select
  to public
  using (bucket_id = 'covers');

drop policy if exists "Owner upload covers" on storage.objects;
create policy "Owner upload covers"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Owner update covers" on storage.objects;
create policy "Owner update covers"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Owner delete covers" on storage.objects;
create policy "Owner delete covers"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
