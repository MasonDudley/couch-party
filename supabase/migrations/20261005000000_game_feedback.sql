-- Post-game feedback from players' phones (Bug / Error / Improvement / Game request).
-- Written and read only by the Next.js API with the service-role key; RLS with no
-- policies keeps it away from the browser's anon key, like the other tables.

create table if not exists public.game_feedback (
  id uuid primary key default gen_random_uuid(),
  game_name text not null,
  room_code text not null,
  player_name text not null,
  category text not null check (category in ('bug', 'error', 'improvement', 'game_request')),
  message text not null default '' check (char_length(message) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists game_feedback_created_idx on public.game_feedback (created_at desc);
create index if not exists game_feedback_game_idx on public.game_feedback (game_name, created_at desc);

alter table public.game_feedback enable row level security;
