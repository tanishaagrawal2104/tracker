alter table public.app_access
  add column if not exists pin_salt text,
  add column if not exists hash_algorithm text not null default 'sha256-legacy',
  add column if not exists session_version bigint not null default 1;

alter table public.access_sessions
  add column if not exists session_version bigint not null default 1,
  add column if not exists revoked_at timestamptz;

update public.app_access
  set session_version = session_version + 1,
      updated_at = clock_timestamp();
delete from public.access_sessions;

alter table public.app_access
  drop constraint if exists app_access_hash_algorithm_check;
alter table public.app_access
  add constraint app_access_hash_algorithm_check
  check (hash_algorithm in ('argon2id', 'sha256-legacy'));

create or replace function public.setup_pin_once(p_pin_hash text, p_pin_salt text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  inserted_count integer;
begin
  if p_pin_hash !~ '^[0-9a-f]{64}$' or p_pin_salt !~ '^[0-9a-f]{32}$' then
    raise exception 'invalid verifier';
  end if;
  insert into public.app_access(id, pin_hash, pin_salt, hash_algorithm, failed_attempts, locked_until)
  values (1, p_pin_hash, p_pin_salt, 'argon2id', 0, null)
  on conflict (id) do nothing;
  get diagnostics inserted_count = row_count;
  return inserted_count = 1;
end;
$$;

create or replace function public.begin_pin_attempt()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  access_row public.app_access%rowtype;
  attempt_count integer;
begin
  select * into access_row
  from public.app_access
  where id = 1
  for update;

  if not found then
    return jsonb_build_object('configured', false, 'blocked', false);
  end if;

  if access_row.locked_until is not null and access_row.locked_until > clock_timestamp() then
    return jsonb_build_object('configured', true, 'blocked', true);
  end if;

  if access_row.locked_until is not null then
    update public.app_access
      set failed_attempts = 0, locked_until = null
      where id = 1;
    access_row.failed_attempts := 0;
  end if;

  attempt_count := access_row.failed_attempts + 1;
  update public.app_access
    set failed_attempts = attempt_count,
        locked_until = case when attempt_count >= 5
          then clock_timestamp() + interval '15 minutes'
          else null
        end,
        updated_at = clock_timestamp()
    where id = 1;

  return jsonb_build_object(
    'configured', true,
    'blocked', false,
    'attempt_number', attempt_count,
    'pin_hash', access_row.pin_hash,
    'pin_salt', access_row.pin_salt,
    'hash_algorithm', access_row.hash_algorithm,
    'session_version', access_row.session_version
  );
end;
$$;

create or replace function public.reset_pin_attempts(p_expected_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  changed_count integer;
begin
  update public.app_access
    set failed_attempts = 0, locked_until = null, updated_at = clock_timestamp()
    where id = 1 and pin_hash = p_expected_hash;
  get diagnostics changed_count = row_count;
  return changed_count = 1;
end;
$$;

create or replace function public.upgrade_legacy_pin(
  p_expected_hash text,
  p_pin_hash text,
  p_pin_salt text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  changed_count integer;
begin
  if p_pin_hash !~ '^[0-9a-f]{64}$' or p_pin_salt !~ '^[0-9a-f]{32}$' then
    raise exception 'invalid verifier';
  end if;
  update public.app_access
    set pin_hash = p_pin_hash,
        pin_salt = p_pin_salt,
        hash_algorithm = 'argon2id',
        failed_attempts = 0,
        locked_until = null,
        updated_at = clock_timestamp()
    where id = 1 and pin_hash = p_expected_hash and hash_algorithm = 'sha256-legacy';
  get diagnostics changed_count = row_count;
  return changed_count = 1;
end;
$$;

create or replace function public.create_access_session(p_token_hash text, p_expected_version bigint)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_version bigint;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid session token hash';
  end if;
  select session_version into current_version
    from public.app_access
    where id = 1;
  if not found then return false; end if;
  if current_version <> p_expected_version then return false; end if;

  delete from public.access_sessions
    where expires_at <= clock_timestamp() or revoked_at is not null;
  insert into public.access_sessions(token_hash, expires_at, session_version, revoked_at)
    values (p_token_hash, clock_timestamp() + interval '30 minutes', current_version, null);
  return true;
end;
$$;

create or replace function public.validate_access_session(p_token_hash text)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.access_sessions s
    join public.app_access a on a.id = 1 and a.session_version = s.session_version
    where s.token_hash = p_token_hash
      and s.revoked_at is null
      and s.expires_at > clock_timestamp()
  );
$$;

create or replace function public.revoke_access_session(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  revoked_count integer;
begin
  delete from public.access_sessions
    where token_hash = p_token_hash and revoked_at is null;
  get diagnostics revoked_count = row_count;
  return revoked_count = 1;
end;
$$;

create or replace function public.change_pin_and_revoke(
  p_expected_hash text,
  p_pin_hash text,
  p_pin_salt text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  access_row public.app_access%rowtype;
begin
  if p_pin_hash !~ '^[0-9a-f]{64}$' or p_pin_salt !~ '^[0-9a-f]{32}$' then
    raise exception 'invalid verifier';
  end if;
  select * into access_row from public.app_access where id = 1 for update;
  if not found or access_row.pin_hash <> p_expected_hash then return false; end if;

  update public.app_access
    set pin_hash = p_pin_hash,
        pin_salt = p_pin_salt,
        hash_algorithm = 'argon2id',
        failed_attempts = 0,
        locked_until = null,
        session_version = session_version + 1,
        updated_at = clock_timestamp()
    where id = 1;
  delete from public.access_sessions;
  return true;
end;
$$;

revoke all on function public.setup_pin_once(text, text) from public, anon, authenticated;
revoke all on function public.begin_pin_attempt() from public, anon, authenticated;
revoke all on function public.reset_pin_attempts(text) from public, anon, authenticated;
revoke all on function public.upgrade_legacy_pin(text, text, text) from public, anon, authenticated;
revoke all on function public.create_access_session(text, bigint) from public, anon, authenticated;
revoke all on function public.validate_access_session(text) from public, anon, authenticated;
revoke all on function public.revoke_access_session(text) from public, anon, authenticated;
revoke all on function public.change_pin_and_revoke(text, text, text) from public, anon, authenticated;

grant execute on function public.setup_pin_once(text, text) to service_role;
grant execute on function public.begin_pin_attempt() to service_role;
grant execute on function public.reset_pin_attempts(text) to service_role;
grant execute on function public.upgrade_legacy_pin(text, text, text) to service_role;
grant execute on function public.create_access_session(text, bigint) to service_role;
grant execute on function public.validate_access_session(text) to service_role;
grant execute on function public.revoke_access_session(text) to service_role;
grant execute on function public.change_pin_and_revoke(text, text, text) to service_role;
