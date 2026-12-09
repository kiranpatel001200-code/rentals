create table if not exists rentnest_private.signup_otp_attempts (
  email_hash text primary key
    check (email_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts smallint not null default 0
    check (failed_attempts between 0 and 5),
  locked_until timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);

alter table rentnest_private.signup_otp_attempts enable row level security;
revoke all on table rentnest_private.signup_otp_attempts from public, anon, authenticated;
grant usage on schema rentnest_private to service_role;
grant select, insert, update, delete on table rentnest_private.signup_otp_attempts to service_role;

create or replace function public.check_signup_otp_lock(p_email_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_locked_until timestamptz;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid email hash' using errcode = '22023';
  end if;

  select a.locked_until into v_locked_until
    from rentnest_private.signup_otp_attempts as a
   where a.email_hash = p_email_hash
   for update;

  if not found then return false; end if;
  if v_locked_until is not null and v_locked_until <= clock_timestamp() then
    delete from rentnest_private.signup_otp_attempts as a where a.email_hash = p_email_hash;
    return false;
  end if;
  return v_locked_until is not null;
end;
$function$;

create or replace function public.record_signup_otp_failure(p_email_hash text)
returns table(failed_attempts integer, is_locked boolean)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid email hash' using errcode = '22023';
  end if;

  return query
  insert into rentnest_private.signup_otp_attempts as current_row
    (email_hash, failed_attempts, locked_until, updated_at)
  values (p_email_hash, 1, null, clock_timestamp())
  on conflict (email_hash) do update
    set failed_attempts = case
          when current_row.locked_until > clock_timestamp() then current_row.failed_attempts
          when current_row.locked_until is not null and current_row.locked_until <= clock_timestamp() then 1
          else least(current_row.failed_attempts + 1, 5)
        end,
        locked_until = case
          when current_row.locked_until > clock_timestamp() then current_row.locked_until
          when current_row.locked_until is not null and current_row.locked_until <= clock_timestamp() then null
          when current_row.failed_attempts + 1 >= 5 then clock_timestamp() + interval '24 hours'
          else null
        end,
        updated_at = clock_timestamp()
  returning rentnest_private.signup_otp_attempts.failed_attempts,
            (rentnest_private.signup_otp_attempts.locked_until is not null
             and rentnest_private.signup_otp_attempts.locked_until > clock_timestamp());
end;
$function$;

create or replace function public.clear_signup_otp_failures(p_email_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid email hash' using errcode = '22023';
  end if;
  delete from rentnest_private.signup_otp_attempts as a where a.email_hash = p_email_hash;
end;
$function$;

revoke all on function public.check_signup_otp_lock(text) from public, anon, authenticated;
revoke all on function public.record_signup_otp_failure(text) from public, anon, authenticated;
revoke all on function public.clear_signup_otp_failures(text) from public, anon, authenticated;
grant execute on function public.check_signup_otp_lock(text) to service_role;
grant execute on function public.record_signup_otp_failure(text) to service_role;
grant execute on function public.clear_signup_otp_failures(text) to service_role;
