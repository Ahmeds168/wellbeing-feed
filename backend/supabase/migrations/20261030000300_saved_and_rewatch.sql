-- Saved videos, and favourites resurfacing when nothing new is left.

-- ---------- Saved videos ----------
create table public.saved_videos (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  video_id    uuid not null references public.videos(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index saved_videos_user_recent_idx on public.saved_videos (user_id, created_at desc);

alter table public.saved_videos enable row level security;
create policy "own saved videos" on public.saved_videos for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Rewatch fallback ----------
-- Same candidate pool as before; when it comes back empty, favourites are offered instead.
-- The feed function updates views.seen_at when it re-serves one, so the same favourite
-- won't come back more than once every 6 hours.
create or replace function public.feed_candidates(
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
    select coalesce(adjacent_topics, '{}') as adjacent_topics, chosen_topics, interest_embedding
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
  -- Cold start: no interests yet -> top-rated videos, chosen topics first
  cold_start as (
    select e.id, 'wildcard'::text as source, 0::real as relevance
      from eligible e, me
     where me.interest_embedding is null
     order by (e.topic = any(me.chosen_topics)) desc,
              (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) desc
     limit p_interest
  ),
  fresh as (
    select * from interest union all select * from adjacent
    union all select * from wildcard union all select * from cold_start
  ),
  -- Nothing new left: bring back videos this user liked (or well-loved ones they didn't rate),
  -- skipping anything they reported or rated poorly, or were shown in the last 6 hours.
  rewatch as (
    select v.id, 'rewatch'::text as source,
           coalesce(greatest(0, 1 - (v.embedding <=> me.interest_embedding)), 0)::real as relevance
      from views s
      join videos v on v.id = s.video_id
      cross join me
      left join ratings r on r.user_id = s.user_id and r.video_id = v.id
     where s.user_id = auth.uid()
       and not exists (select 1 from fresh)
       and s.seen_at < now() - interval '6 hours'
       and v.credibility >= p_min_credibility
       and not exists (select 1 from flags f where f.user_id = s.user_id and f.video_id = v.id)
       and (r.improved_day >= 0.5
            or (r.improved_day is null
                and (v.wellbeing_avg * v.rating_count + 0.6 * 10) / (v.rating_count + 10) >= 0.6))
     order by coalesce(r.improved_day, 0) desc, random()
     limit p_interest
  ),
  pool as (
    select * from fresh union all select * from rewatch
  )
  select v.id, v.creator_id, v.title, v.url, v.topic, v.tone,
         v.wellbeing_avg, v.rating_count, v.credibility, v.published_at,
         c.quality as creator_quality, p.relevance, p.source
    from pool p
    join videos v on v.id = p.id
    join creators c on c.id = v.creator_id;
$$;
