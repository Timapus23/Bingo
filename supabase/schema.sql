-- Bingo score keeper: database setup for Supabase.
-- Run this whole file in your project's SQL Editor (Dashboard → SQL Editor → New query → Run).
-- It is safe to run again: it only creates what is missing and replaces the functions.
--
-- Then set the group code (the code friends type once to see the games) in a separate query:
--   select public.set_group_code('your-code');
-- Run that again any time to change it. The code is stored hashed and is never in this repo.

create extension if not exists pgcrypto with schema extensions;

-- One row per game. `data` holds players, settings and rounds as JSON.
-- The website cannot touch this table directly: it reads and writes through the functions below.
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  data jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- PINs live in their own table that the website can never read.
create table if not exists public.game_pins (
  game_id uuid primary key references public.games(id) on delete cascade,
  pin_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz
);

-- One row holding the hashed group code.
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  group_code_hash text
);

alter table public.games enable row level security;
alter table public.game_pins enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists "games are readable by everyone" on public.games;

revoke all on public.games from anon, authenticated;
revoke all on public.game_pins from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;

-- Games are no longer read straight from the table, so they are not streamed either:
-- the app tells open pages to reload through a Realtime broadcast instead.
do $$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games'
  ) then
    alter publication supabase_realtime drop table public.games;
  end if;
end;
$$;

-- Only you, in the SQL Editor, can run this. The website cannot.
create or replace function public.set_group_code(p_code text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_code is null or length(trim(p_code)) < 6 then
    raise exception 'The group code must be at least 6 characters';
  end if;
  insert into public.app_settings (id, group_code_hash)
  values (1, extensions.crypt(trim(p_code), extensions.gen_salt('bf')))
  on conflict (id) do update set group_code_hash = excluded.group_code_hash;
  return 'Group code saved';
end;
$$;

-- Returns 'OK', 'GROUP_CODE_WRONG' or 'GROUP_CODE_NOT_SET'. A wrong code waits a second, to slow guessing.
create or replace function public._group_status(p_code text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  stored text;
begin
  select group_code_hash into stored from public.app_settings where id = 1;
  if stored is null then
    return 'GROUP_CODE_NOT_SET';
  end if;
  if stored = extensions.crypt(trim(coalesce(p_code, '')), stored) then
    return 'OK';
  end if;
  perform pg_sleep(1);
  return 'GROUP_CODE_WRONG';
end;
$$;

create or replace function public._require_group(p_code text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  status text := public._group_status(p_code);
begin
  if status <> 'OK' then
    raise exception '%', status;
  end if;
end;
$$;

-- Checks a PIN and slows down guessing: after 5 wrong PINs the game is locked for 5 minutes.
-- It returns a status instead of raising, so the failed-attempt counter is kept.
create or replace function public._verify_pin(p_id uuid, p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  rec public.game_pins%rowtype;
begin
  select * into rec from public.game_pins where game_id = p_id for update;
  if not found then
    return 'GAME_NOT_FOUND';
  end if;
  if rec.locked_until is not null and rec.locked_until > now() then
    return 'PIN_LOCKED';
  end if;
  if rec.pin_hash <> extensions.crypt(coalesce(p_pin, ''), rec.pin_hash) then
    if rec.failed_attempts + 1 >= 5 then
      update public.game_pins set failed_attempts = 0, locked_until = now() + interval '5 minutes'
       where game_id = p_id;
    else
      update public.game_pins set failed_attempts = rec.failed_attempts + 1 where game_id = p_id;
    end if;
    return 'PIN_WRONG';
  end if;
  update public.game_pins set failed_attempts = 0, locked_until = null where game_id = p_id;
  return 'OK';
end;
$$;

-- Returns 'OK', 'GROUP_CODE_WRONG' or 'GROUP_CODE_NOT_SET'.
create or replace function public.check_group_code(p_code text)
returns text
language sql
security definer
set search_path = public, extensions
as $$
  select public._group_status(p_code);
$$;

create or replace function public.list_games(p_code text)
returns setof public.games
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._require_group(p_code);
  return query select * from public.games order by created_at desc limit 200;
end;
$$;

create or replace function public.get_game(p_code text, p_id uuid)
returns setof public.games
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._require_group(p_code);
  return query select * from public.games where id = p_id;
end;
$$;

drop function if exists public.create_game(text, text, jsonb);

create or replace function public.create_game(p_code text, p_title text, p_pin text, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  new_id uuid;
begin
  perform public._require_group(p_code);
  if p_pin is null or length(p_pin) < 4 then
    raise exception 'PIN_TOO_SHORT';
  end if;
  insert into public.games (title, data) values (left(coalesce(nullif(trim(p_title), ''), 'เกมบิงโก'), 100), p_data)
  returning id into new_id;
  insert into public.game_pins (game_id, pin_hash) values (new_id, extensions.crypt(p_pin, extensions.gen_salt('bf')));
  return new_id;
end;
$$;

-- Returns: 'OK', 'PIN_WRONG', 'PIN_LOCKED', 'GAME_NOT_FOUND'.
create or replace function public.check_pin(p_id uuid, p_pin text)
returns text
language sql
security definer
set search_path = public, extensions
as $$
  select public._verify_pin(p_id, p_pin);
$$;

-- Saves a new state of the game if the PIN is right and nobody saved in between.
-- Returns the new version, or one of: 'PIN_WRONG', 'PIN_LOCKED', 'GAME_NOT_FOUND', 'VERSION_CONFLICT'.
create or replace function public.update_game(p_id uuid, p_pin text, p_version integer, p_title text, p_data jsonb)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  status text;
  new_version integer;
begin
  status := public._verify_pin(p_id, p_pin);
  if status <> 'OK' then
    return status;
  end if;
  update public.games
     set data = p_data,
         title = left(coalesce(nullif(trim(p_title), ''), title), 100),
         version = version + 1,
         updated_at = now()
   where id = p_id and version = p_version
  returning version into new_version;
  if new_version is null then
    return 'VERSION_CONFLICT';
  end if;
  return new_version::text;
end;
$$;

-- Returns 'OK' or one of: 'PIN_WRONG', 'PIN_LOCKED', 'GAME_NOT_FOUND'.
create or replace function public.delete_game(p_id uuid, p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  status text;
begin
  status := public._verify_pin(p_id, p_pin);
  if status <> 'OK' then
    return status;
  end if;
  delete from public.games where id = p_id;
  return 'OK';
end;
$$;

revoke all on function public.set_group_code(text) from public, anon, authenticated;
revoke all on function public._group_status(text) from public, anon, authenticated;
revoke all on function public._require_group(text) from public, anon, authenticated;
revoke all on function public._verify_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.check_group_code(text) to anon, authenticated;
grant execute on function public.list_games(text) to anon, authenticated;
grant execute on function public.get_game(text, uuid) to anon, authenticated;
grant execute on function public.create_game(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.check_pin(uuid, text) to anon, authenticated;
grant execute on function public.update_game(uuid, text, integer, text, jsonb) to anon, authenticated;
grant execute on function public.delete_game(uuid, text) to anon, authenticated;
