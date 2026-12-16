-- Bingo score keeper: database setup for Supabase.
-- Run this whole file once in your project's SQL Editor (Dashboard → SQL Editor → New query → Run).
-- It is safe to run again: it only creates what is missing and replaces the functions.

create extension if not exists pgcrypto with schema extensions;

-- One row per game. `data` holds players, settings and rounds as JSON.
-- Anyone with the site can read games; nobody can write to this table directly.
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

alter table public.games enable row level security;
alter table public.game_pins enable row level security;

drop policy if exists "games are readable by everyone" on public.games;
create policy "games are readable by everyone" on public.games for select using (true);

revoke all on public.games from anon, authenticated;
grant select on public.games to anon, authenticated;
revoke all on public.game_pins from anon, authenticated;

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

create or replace function public.create_game(p_title text, p_pin text, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  new_id uuid;
begin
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

revoke all on function public._verify_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.create_game(text, text, jsonb) to anon, authenticated;
grant execute on function public.check_pin(uuid, text) to anon, authenticated;
grant execute on function public.update_game(uuid, text, integer, text, jsonb) to anon, authenticated;
grant execute on function public.delete_game(uuid, text) to anon, authenticated;

-- Send changes to open pages straight away.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games'
  ) then
    alter publication supabase_realtime add table public.games;
  end if;
end;
$$;
