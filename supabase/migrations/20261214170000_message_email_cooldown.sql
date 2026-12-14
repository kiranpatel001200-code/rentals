-- RenterHere message email notification cooldown.
-- Enforces one notification email per recipient in any rolling 30-minute window.
-- The cooldown is shared by both renter->landlord and landlord->renter notifications.

create schema if not exists private;

create table if not exists private.renterhere_message_email_cooldowns (
  recipient_id uuid primary key references auth.users(id) on delete cascade,
  last_sent_at timestamptz not null
);

alter table private.renterhere_message_email_cooldowns enable row level security;
revoke all on table private.renterhere_message_email_cooldowns from public, anon, authenticated, service_role;

create or replace function public.renterhere_claim_message_email_cooldown(p_recipient_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_claimed_at timestamptz;
begin
  if p_recipient_id is null then
    return null;
  end if;

  insert into private.renterhere_message_email_cooldowns as current_limit
    (recipient_id, last_sent_at)
  values
    (p_recipient_id, v_now)
  on conflict (recipient_id) do update
    set last_sent_at = excluded.last_sent_at
    where current_limit.last_sent_at <= excluded.last_sent_at - interval '30 minutes'
  returning last_sent_at into v_claimed_at;

  return v_claimed_at;
end;
$$;

create or replace function public.renterhere_release_message_email_cooldown(
  p_recipient_id uuid,
  p_claimed_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_recipient_id is null or p_claimed_at is null then
    return false;
  end if;

  delete from private.renterhere_message_email_cooldowns
  where recipient_id = p_recipient_id
    and last_sent_at = p_claimed_at;

  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$$;

-- These functions are internal Edge Function operations, not browser RPC endpoints.
revoke all on function public.renterhere_claim_message_email_cooldown(uuid) from public, anon, authenticated;
revoke all on function public.renterhere_release_message_email_cooldown(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.renterhere_claim_message_email_cooldown(uuid) to service_role;
grant execute on function public.renterhere_release_message_email_cooldown(uuid, timestamptz) to service_role;
