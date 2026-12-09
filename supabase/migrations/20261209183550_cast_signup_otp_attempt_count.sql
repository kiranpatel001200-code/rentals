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
  returning current_row.failed_attempts::integer,
            (current_row.locked_until is not null
             and current_row.locked_until > clock_timestamp());
end;
$function$;
