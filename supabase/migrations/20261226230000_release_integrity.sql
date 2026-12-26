-- Keep signed clip delivery consistent with row visibility.
update storage.buckets set public = false where id = 'shared-clips';

create table public.game_delta_receipts (
  user_id uuid not null references auth.users on delete cascade,
  event_id uuid not null,
  created_at timestamptz not null default now(),
  primary key(user_id,event_id)
);
alter table public.game_delta_receipts enable row level security;
revoke all on public.game_delta_receipts from public, anon, authenticated;
create function public.apply_game_delta(event_id uuid, game text, title text, seconds integer, longest integer, starts integer)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or length(game) not between 1 and 200 or starts not in (0,1) or seconds < 0 or longest < 0 then
    raise exception 'Invalid playtime event';
  end if;
  insert into public.game_delta_receipts(user_id,event_id) values(uid,$1) on conflict do nothing;
  if not found then return; end if;
  insert into public.user_game_playtime as p(user_id,game_key,title_snapshot,total_seconds,longest_session_seconds,launch_count)
    values(uid,game,title,seconds,longest,starts)
    on conflict(user_id,game_key) do update set
    total_seconds=p.total_seconds+excluded.total_seconds,
    longest_session_seconds=greatest(p.longest_session_seconds,excluded.longest_session_seconds),
    launch_count=p.launch_count+excluded.launch_count,
    title_snapshot=excluded.title_snapshot,
    last_launched_at=case when starts=1 then now() else p.last_launched_at end;
end $$;
revoke all on function public.apply_game_delta(uuid,text,text,integer,integer,integer) from public,anon;
grant execute on function public.apply_game_delta(uuid,text,text,integer,integer,integer) to authenticated;

create table public.spotify_login_attempts(
  nonce uuid primary key, user_id uuid not null references auth.users on delete cascade, expires_at timestamptz not null
);
alter table public.spotify_login_attempts enable row level security;
revoke all on public.spotify_login_attempts from public,anon,authenticated;
grant select,insert,delete on public.spotify_login_attempts to service_role;
create function public.private_clip_storage_ready() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from storage.buckets where id='shared-clips' and public=false);
$$;
revoke all on function public.private_clip_storage_ready() from public,anon;
grant execute on function public.private_clip_storage_ready() to authenticated;
