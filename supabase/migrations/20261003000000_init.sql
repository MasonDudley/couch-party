-- Couch Party: initial schema.
-- All game traffic goes through the Next.js API using the service-role key.
-- RLS is enabled with NO policies, so the public anon key (used in browsers only
-- for Realtime broadcast pings) can never read rooms, votes, or house decks.

create table if not exists public.rooms (
  code text primary key,
  state jsonb not null,
  version integer not null default 1,
  creator_ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rooms_updated_at_idx on public.rooms (updated_at);
create index if not exists rooms_creator_idx on public.rooms (creator_ip_hash, created_at);

create table if not exists public.room_presence (
  room_code text not null references public.rooms (code) on delete cascade,
  player_id text not null,
  last_seen timestamptz not null default now(),
  primary key (room_code, player_id)
);

create table if not exists public.house_cards (
  id uuid primary key default gen_random_uuid(),
  deck_key_hash text not null,
  card_id text not null,
  deck text not null default 'custom',
  format text not null check (format in ('position', 'versus')),
  text text,
  side_a text,
  side_b text,
  context text,
  heat smallint not null default 1 check (heat between 1 and 3),
  origin_room text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (deck_key_hash, card_id)
);
create index if not exists house_cards_deck_idx on public.house_cards (deck_key_hash, created_at desc);

alter table public.rooms enable row level security;
alter table public.room_presence enable row level security;
alter table public.house_cards enable row level security;
