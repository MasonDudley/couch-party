-- Feedback limits follow a seat across renames and server instances.
alter table public.game_feedback add column if not exists player_id text;
create index if not exists game_feedback_seat_idx
  on public.game_feedback (room_code, player_id, created_at desc);

-- The old room lock and optimistic version check prevent a concurrent host/TV
-- request from creating an orphan destination. Both writes commit together.
create or replace function public.create_fresh_room(
  old_code text, expected_version integer, next_state jsonb,
  ip_hash text, created_since timestamptz, create_limit integer
) returns text language plpgsql set search_path = public as $$
declare
  old_room public.rooms%rowtype;
begin
  select * into old_room from public.rooms where code = old_code for update;
  if not found or old_room.version <> expected_version or old_room.state->>'movedTo' is not null then
    return 'conflict';
  end if;
  -- Serialize quota checks for fresh-room transactions sharing an IP.
  perform pg_advisory_xact_lock(hashtextextended(ip_hash, 0));
  if (select count(*) from public.rooms where creator_ip_hash = ip_hash and created_at >= created_since) >= create_limit then
    return 'limited';
  end if;
  insert into public.rooms (code, state, version, creator_ip_hash)
    values (next_state->>'code', next_state, 1, ip_hash)
    on conflict (code) do nothing;
  if not found then return 'collision'; end if;
  update public.rooms set
    state = jsonb_set(state, '{movedTo}', to_jsonb(next_state->>'code')),
    version = version + 1, updated_at = now()
    where code = old_code;
  return 'created';
end;
$$;
revoke all on function public.create_fresh_room(text, integer, jsonb, text, timestamptz, integer) from public;
revoke execute on function public.create_fresh_room(text, integer, jsonb, text, timestamptz, integer) from anon, authenticated;
grant execute on function public.create_fresh_room(text, integer, jsonb, text, timestamptz, integer) to service_role;
