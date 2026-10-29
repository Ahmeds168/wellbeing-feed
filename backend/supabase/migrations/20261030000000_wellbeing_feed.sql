-- Wellbeing-first video feed: schema, triggers, candidate RPC and RLS.
-- Embeddings are 384-dim (e.g. gte-small, which Supabase Edge Functions can run natively).

create extension if not exists vector with schema extensions;

-- ---------- Tables ----------

create table public.creators (
  id          uuid primary key default gen_random_uuid(),
  handle      text unique not null,
  quality     real not null default 0.6 check (quality between 0 and 1),
  created_at  timestamptz not null default now()
);

create table public.videos (
  id             uuid primary key default gen_random_uuid(),
  creator_id     uuid not null references public.creators(id) on delete cascade,
  title          text not null,
  url            text not null,
  topic          text not null,
  tone           text not null default 'neutral' check (tone in ('calm','neutral','intense')),
  embedding      extensions.vector(384) not null,
  wellbeing_avg  real not null default 0 check (wellbeing_avg between 0 and 1),
  rating_count   integer not null default 0,
  credibility    real not null default 0.8 check (credibility between 0 and 1),
  published_at   timestamptz not null default now()
);

create index videos_embedding_idx on public.videos using hnsw (embedding extensions.vector_cosine_ops);
create index videos_topic_idx     on public.videos (topic);
create index videos_creator_idx   on public.videos (creator_id);

create table public.profiles (
  id                   uuid primary key references auth.users(id) on delete cascade,
  interest_embedding   extensions.vector(384),
  adjacent_topics      text[] not null default '{}',
  videos_this_session  integer not null default 0,
  last_active_at       timestamptz not null default now()
);

-- "Did this improve your day?" — one rating per user per video, 0..1
create table public.ratings (
  user_id       uuid not null references auth.users(id) on delete cascade,
  video_id      uuid not null references public.videos(id) on delete cascade,
  improved_day  real not null check (improved_day between 0 and 1),
  created_at    timestamptz not null default now(),
  primary key (user_id, video_id)
);

-- Session mood check, 1..5
create table public.mood_checks (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  mood        smallint not null check (mood between 1 and 5),
  created_at  timestamptz not null default now()
);
create index mood_checks_user_idx on public.mood_checks (user_id, created_at desc);

-- Misinformation flags, one per user per video
create table public.flags (
  user_id     uuid not null references auth.users(id) on delete cascade,
  video_id    uuid not null references public.videos(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, video_id)
);

-- Users whose flags carry more weight (moderators, fact-checkers). Managed by admins only.
create table public.trusted_reporters (
  user_id  uuid primary key references auth.users(id) on delete cascade
);

-- Everything a user has been served, so the feed never repeats
create table public.views (
  user_id   uuid not null references auth.users(id) on delete cascade,
  video_id  uuid not null references public.videos(id) on delete cascade,
  seen_at   timestamptz not null default now(),
  primary key (user_id, video_id)
);

-- ---------- Triggers ----------

-- New user -> empty profile
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Rating -> update the video's running wellbeing average and its creator's quality
create function public.apply_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_creator uuid;
begin
  if tg_op = 'INSERT' then
    update videos
       set wellbeing_avg = (wellbeing_avg * rating_count + new.improved_day) / (rating_count + 1),
           rating_count  = rating_count + 1
     where id = new.video_id
     returning creator_id into v_creator;
  else -- UPDATE: user changed their rating
    update videos
       set wellbeing_avg = greatest(0, least(1,
             wellbeing_avg + (new.improved_day - old.improved_day) / greatest(rating_count, 1)))
     where id = new.video_id
     returning creator_id into v_creator;
  end if;

  update creators c
     set quality = coalesce((
           select sum(v.wellbeing_avg * v.rating_count) / nullif(sum(v.rating_count), 0)
             from videos v where v.creator_id = c.id), c.quality)
   where c.id = v_creator;
  return new;
end $$;

create trigger on_rating
  after insert or update of improved_day on public.ratings
  for each row execute function public.apply_rating();

-- Flag -> lower credibility (trusted reporters count 10x)
create function public.apply_flag() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_penalty real;
begin
  v_penalty := case when exists (select 1 from trusted_reporters where user_id = new.user_id)
                    then 0.2 else 0.02 end;
  update videos set credibility = greatest(0, credibility - v_penalty) where id = new.video_id;
  return new;
end $$;

create trigger on_flag
  after insert on public.flags
  for each row execute function public.apply_flag();

-- ---------- Candidate pool RPC ----------
-- Returns ~200 unseen candidates for the calling user: 70% interest, 20% adjacent, 10% wildcard.
-- Scoring and diversity happen in the feed function.

create function public.feed_candidates(
  p_interest        int  default 140,
  p_adjacent        int  default 40,
  p_wildcard        int  default 20,
  p_min_credibility real default 0.3
)
returns table (
  id uuid, creator_id uuid, title text, url text, topic text, tone text,
  wellbeing_avg real, rating_count int, credibility real, published_at timestamptz,
  creator_quality real, relevance real, source text
)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (
    select coalesce(adjacent_topics, '{}') as adjacent_topics, interest_embedding
      from profiles where id = auth.uid()
  ),
  eligible as (
    select v.*
      from videos v
     where v.credibility >= p_min_credibility
       and not exists (select 1 from views s where s.user_id = auth.uid() and s.video_id = v.id)
  ),
  interest as (
    select e.id, 'interest'::text as source,
           greatest(0, 1 - (e.embedding <=> me.interest_embedding))::real as relevance
      from eligible e, me
     where me.interest_embedding is not null
     order by e.embedding <=> me.interest_embedding
     limit p_interest
  ),
  adjacent as (
    select e.id, 'adjacent'::text as source,
           coalesce(greatest(0, 1 - (e.embedding <=> me.interest_embedding)), 0)::real as relevance
      from eligible e, me
     where e.topic = any(me.adjacent_topics)
       and e.id not in (select id from interest)
     order by (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) desc
     limit p_adjacent
  ),
  wildcard as (
    -- Highly rated videos from anywhere. random() is fine at small scale;
    -- swap for TABLESAMPLE or a precomputed pool once the catalog is large.
    select e.id, 'wildcard'::text as source,
           coalesce(greatest(0, 1 - (e.embedding <=> me.interest_embedding)), 0)::real as relevance
      from eligible e, me
     where (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) >= 0.7
       and e.id not in (select id from interest)
       and e.id not in (select id from adjacent)
     order by random()
     limit p_wildcard
  ),
  -- Cold start: a new user with no interests yet gets top-rated videos instead
  cold_start as (
    select e.id, 'wildcard'::text as source, 0::real as relevance
      from eligible e, me
     where me.interest_embedding is null
     order by (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) desc
     limit p_interest
  ),
  pool as (
    select * from interest union all select * from adjacent
    union all select * from wildcard union all select * from cold_start
  )
  select v.id, v.creator_id, v.title, v.url, v.topic, v.tone,
         v.wellbeing_avg, v.rating_count, v.credibility, v.published_at,
         c.quality as creator_quality, p.relevance, p.source
    from pool p
    join videos v on v.id = p.id
    join creators c on c.id = v.creator_id;
$$;

-- ---------- Row level security ----------

alter table public.creators          enable row level security;
alter table public.videos            enable row level security;
alter table public.profiles          enable row level security;
alter table public.ratings           enable row level security;
alter table public.mood_checks       enable row level security;
alter table public.flags             enable row level security;
alter table public.trusted_reporters enable row level security;
alter table public.views             enable row level security;

-- Catalog is readable by signed-in users; writes go through the service role
create policy "read creators" on public.creators for select to authenticated using (true);
create policy "read videos"   on public.videos   for select to authenticated using (true);

-- Users see and edit only their own rows
create policy "own profile read"   on public.profiles for select to authenticated using (id = auth.uid());
create policy "own profile update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "own ratings" on public.ratings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own moods"   on public.mood_checks for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own flags"   on public.flags for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own views"   on public.views for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- trusted_reporters: no policies, so only the service role can read or write it

revoke execute on function public.feed_candidates(int, int, int, real) from public, anon;
grant  execute on function public.feed_candidates(int, int, int, real) to authenticated;
